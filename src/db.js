import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { invariant } from './errors.js';

export class Store {
  constructor(path = ':memory:') {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
    const version = this.db.prepare('PRAGMA user_version').get().user_version;
    if (version > 1) {
      this.db.close();
      throw new Error('Banco de uma versão mais recente. Atualize o bot.');
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS guild_settings (
        guild_id TEXT PRIMARY KEY, category_id TEXT NOT NULL, support_role_id TEXT NOT NULL,
        log_channel_id TEXT NOT NULL, archive_category_id TEXT, panel_channel_id TEXT, panel_message_id TEXT,
        ai_enabled INTEGER NOT NULL DEFAULT 0 CHECK(ai_enabled IN (0,1))
      );
      CREATE TABLE IF NOT EXISTS tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, owner_id TEXT NOT NULL,
        channel_id TEXT UNIQUE, control_message_id TEXT, kind TEXT NOT NULL, subject TEXT NOT NULL,
        description TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'creating'
          CHECK(status IN ('creating','open','closing','closed','failed')),
        assignee_id TEXT, human_requested INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL, closed_at INTEGER, closed_by TEXT, close_reason TEXT,
        log_message_id TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_active_ticket ON tickets(guild_id,owner_id)
        WHERE status IN ('creating','open','closing');
      CREATE INDEX IF NOT EXISTS ticket_status ON tickets(status);
      CREATE TABLE IF NOT EXISTS participants (
        ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL, PRIMARY KEY(ticket_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS knowledge (
        id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, title TEXT NOT NULL,
        body TEXT NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS knowledge_guild ON knowledge(guild_id);
      CREATE TABLE IF NOT EXISTS ai_usage (
        day TEXT NOT NULL, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, count INTEGER NOT NULL,
        PRIMARY KEY(day,guild_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id INTEGER REFERENCES tickets(id) ON DELETE CASCADE,
        guild_id TEXT NOT NULL, actor_id TEXT NOT NULL, action TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      PRAGMA user_version=1;
    `);
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  close() {
    this.db.close();
  }
  settings(guildId) {
    return this.db.prepare('SELECT * FROM guild_settings WHERE guild_id=?').get(guildId);
  }
  configure(guildId, categoryId, roleId, logId, archiveId = null) {
    this.db
      .prepare(
        `INSERT INTO guild_settings(guild_id,category_id,support_role_id,log_channel_id,archive_category_id)
      VALUES(?,?,?,?,?) ON CONFLICT(guild_id) DO UPDATE SET category_id=excluded.category_id,
      support_role_id=excluded.support_role_id,log_channel_id=excluded.log_channel_id,
      archive_category_id=excluded.archive_category_id`,
      )
      .run(guildId, categoryId, roleId, logId, archiveId);
  }
  panel(guildId, channelId, messageId) {
    this.db
      .prepare('UPDATE guild_settings SET panel_channel_id=?,panel_message_id=? WHERE guild_id=?')
      .run(channelId, messageId, guildId);
  }
  enableAi(guildId, enabled) {
    this.db
      .prepare('UPDATE guild_settings SET ai_enabled=? WHERE guild_id=?')
      .run(Number(enabled), guildId);
  }
  ticket(id) {
    return this.db.prepare('SELECT * FROM tickets WHERE id=?').get(id);
  }
  byChannel(channelId) {
    return this.db.prepare('SELECT * FROM tickets WHERE channel_id=?').get(channelId);
  }
  active(guildId, ownerId) {
    return this.db
      .prepare(
        "SELECT * FROM tickets WHERE guild_id=? AND owner_id=? AND status IN ('creating','open','closing')",
      )
      .get(guildId, ownerId);
  }
  reserve({ guildId, ownerId, kind, subject, description }, cooldown, now = Date.now()) {
    return this.transaction(() => {
      const active = this.active(guildId, ownerId);
      invariant(
        !active,
        active?.channel_id
          ? `Você já tem um atendimento em <#${active.channel_id}>.`
          : 'Seu atendimento já está sendo preparado.',
      );
      const recent = this.db
        .prepare(
          'SELECT created_at FROM tickets WHERE guild_id=? AND owner_id=? ORDER BY id DESC LIMIT 1',
        )
        .get(guildId, ownerId);
      invariant(
        !recent || now - recent.created_at >= cooldown,
        'Aguarde um momento antes de abrir outro atendimento.',
      );
      const count = this.db
        .prepare(
          "SELECT COUNT(*) AS total FROM tickets WHERE guild_id=? AND status IN ('creating','open','closing')",
        )
        .get(guildId).total;
      invariant(count < 45, 'A central está com muitos atendimentos. Tente novamente mais tarde.');
      const result = this.db
        .prepare(
          `INSERT INTO tickets(guild_id,owner_id,kind,subject,description,created_at)
        VALUES(?,?,?,?,?,?)`,
        )
        .run(guildId, ownerId, kind, subject, description, now);
      return this.ticket(Number(result.lastInsertRowid));
    });
  }
  attach(id, channelId) {
    this.db
      .prepare("UPDATE tickets SET channel_id=?,status='open' WHERE id=? AND status='creating'")
      .run(channelId, id);
  }
  control(id, messageId) {
    this.db.prepare('UPDATE tickets SET control_message_id=? WHERE id=?').run(messageId, id);
  }
  fail(id) {
    this.db
      .prepare("UPDATE tickets SET status='failed',closed_at=? WHERE id=? AND status='creating'")
      .run(Date.now(), id);
  }
  claim(id, actorId) {
    const changes = this.db
      .prepare(
        "UPDATE tickets SET assignee_id=? WHERE id=? AND status='open' AND assignee_id IS NULL",
      )
      .run(actorId, id).changes;
    invariant(changes === 1, 'Este atendimento já foi assumido ou encerrado.');
  }
  human(id) {
    this.db.prepare("UPDATE tickets SET human_requested=1 WHERE id=? AND status='open'").run(id);
  }
  beginClose(id, actorId, reason) {
    const result = this.db
      .prepare(
        "UPDATE tickets SET status='closing',closed_by=?,close_reason=? WHERE id=? AND status='open'",
      )
      .run(actorId, reason, id);
    invariant(result.changes === 1, 'O atendimento já está em encerramento.');
  }
  logMessage(id, messageId) {
    this.db.prepare('UPDATE tickets SET log_message_id=? WHERE id=?').run(messageId, id);
  }
  finishClose(id) {
    this.db
      .prepare(
        "UPDATE tickets SET status='closed',closed_at=?,subject='',description='' WHERE id=? AND status IN ('open','closing')",
      )
      .run(Date.now(), id);
  }
  deleted(id) {
    this.db.prepare('UPDATE tickets SET channel_id=NULL WHERE id=?').run(id);
  }
  pending() {
    return this.db.prepare("SELECT * FROM tickets WHERE status IN ('creating','closing')").all();
  }
  openTickets() {
    return this.db.prepare("SELECT * FROM tickets WHERE status='open'").all();
  }
  hasChannels(guildId) {
    return Boolean(
      this.db
        .prepare('SELECT 1 FROM tickets WHERE guild_id=? AND channel_id IS NOT NULL LIMIT 1')
        .get(guildId),
    );
  }
  addParticipant(id, userId) {
    this.db
      .prepare('INSERT OR IGNORE INTO participants(ticket_id,user_id) VALUES(?,?)')
      .run(id, userId);
  }
  removeParticipant(id, userId) {
    this.db.prepare('DELETE FROM participants WHERE ticket_id=? AND user_id=?').run(id, userId);
  }
  participants(id) {
    return this.db
      .prepare('SELECT user_id FROM participants WHERE ticket_id=?')
      .all(id)
      .map((row) => row.user_id);
  }
  knowledge(guildId) {
    return this.db
      .prepare('SELECT * FROM knowledge WHERE guild_id=? ORDER BY id DESC LIMIT 100')
      .all(guildId);
  }
  article(id, guildId) {
    return this.db.prepare('SELECT * FROM knowledge WHERE id=? AND guild_id=?').get(id, guildId);
  }
  saveArticle(guildId, title, body, id = null) {
    if (id !== null) {
      invariant(this.article(id, guildId), 'Artigo não encontrado neste servidor.');
      this.db
        .prepare('UPDATE knowledge SET title=?,body=?,updated_at=? WHERE id=? AND guild_id=?')
        .run(title, body, Date.now(), id, guildId);
      return id;
    }
    invariant(
      this.knowledge(guildId).length < 100,
      'Limite de 100 artigos atingido. Edite ou remova um artigo.',
    );
    return Number(
      this.db
        .prepare('INSERT INTO knowledge(guild_id,title,body,updated_at) VALUES(?,?,?,?)')
        .run(guildId, title, body, Date.now()).lastInsertRowid,
    );
  }
  deleteArticle(id, guildId) {
    invariant(
      this.db.prepare('DELETE FROM knowledge WHERE id=? AND guild_id=?').run(id, guildId)
        .changes === 1,
      'Artigo não encontrado neste servidor.',
    );
  }
  reserveAi(guildId, userId, guildLimit, userLimit, now = new Date()) {
    const day = now.toISOString().slice(0, 10);
    return this.transaction(() => {
      const total = this.db
        .prepare('SELECT COALESCE(SUM(count),0) AS total FROM ai_usage WHERE guild_id=? AND day=?')
        .get(guildId, day).total;
      const used =
        this.db
          .prepare('SELECT count FROM ai_usage WHERE guild_id=? AND user_id=? AND day=?')
          .get(guildId, userId, day)?.count || 0;
      invariant(
        total < guildLimit && used < userLimit,
        'O limite diário da IA foi atingido. A equipe pode continuar seu atendimento.',
      );
      this.db
        .prepare(
          `INSERT INTO ai_usage(day,guild_id,user_id,count) VALUES(?,?,?,1)
        ON CONFLICT(day,guild_id,user_id) DO UPDATE SET count=count+1`,
        )
        .run(day, guildId, userId);
    });
  }
  audit(ticket, actorId, action) {
    this.db
      .prepare('INSERT INTO audit(ticket_id,guild_id,actor_id,action,created_at) VALUES(?,?,?,?,?)')
      .run(ticket.id, ticket.guild_id, actorId, action, Date.now());
  }
  stats(guildId) {
    return this.db
      .prepare(
        `SELECT COUNT(*) AS total,
      SUM(CASE WHEN status='open' THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN status='closed' THEN 1 ELSE 0 END) AS closed FROM tickets WHERE guild_id=?`,
      )
      .get(guildId);
  }
  prune(days, now = Date.now()) {
    this.db
      .prepare(
        "DELETE FROM tickets WHERE (status='failed' OR (status='closed' AND channel_id IS NULL)) AND closed_at < ?",
      )
      .run(now - days * 86400000);
    this.db
      .prepare('DELETE FROM ai_usage WHERE day < ?')
      .run(new Date(now - 7 * 86400000).toISOString().slice(0, 10));
    this.db.exec('PRAGMA wal_checkpoint(PASSIVE)');
  }
}
