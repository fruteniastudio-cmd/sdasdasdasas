// Não serializa erros, mensagens do cliente, cabeçalhos HTTP ou variáveis de ambiente.
const levels = { debug: 10, info: 20, warn: 30, error: 40 };
export function createLogger(level = 'info', sink = console) {
  return Object.fromEntries(
    Object.keys(levels).map((name) => [
      name,
      (event, fields = {}) => {
        if (levels[name] < levels[level]) return;
        const safe = {};
        for (const key of ['guildId', 'ticketId', 'interactionId', 'code', 'count', 'rssMb']) {
          if (['string', 'number'].includes(typeof fields[key])) safe[key] = fields[key];
        }
        sink[name === 'debug' ? 'log' : name](
          JSON.stringify({ time: new Date().toISOString(), level: name, event, ...safe }),
        );
      },
    ]),
  );
}
