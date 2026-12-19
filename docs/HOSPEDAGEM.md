# Hospedagem e manutenção

Use disco persistente local e uma única réplica. O bot mantém uma conexão de saída com o Discord; nenhuma porta de entrada precisa ser exposta. Uma máquina com 512 MB ou mais de RAM é um ponto inicial de planejamento, sem garantia de capacidade; acompanhe a memória real em `/atendimento status`.

## Docker Compose

Instale Docker Engine e Compose na VPS. Copie o projeto e preencha `.env`. O Dockerfile não copia credenciais, banco, backups ou dependências da máquina de desenvolvimento.

```sh
docker compose build
docker compose run --rm bot npm run invite
```

Abra o convite e adicione o bot ao servidor. Depois:

```sh
docker compose run --rm bot npm run commands:register
docker compose run --rm bot npm run emojis:upload
docker compose up -d
docker compose logs --tail=100 -f bot
```

Os volumes `ticket-data`, `ticket-backups` e `ticket-config` guardam respectivamente o SQLite, os backups e os IDs de emojis. O diretório `config` da imagem inicial é copiado para o volume na primeira execução. Depois disso, o arquivo efetivo fica em `/app/config/emojis.json` no volume. Para obter uma cópia local:

```sh
docker compose cp bot:/app/config/emojis.json ./config/emojis.json
```

O processo executa como usuário `node`, com raiz somente leitura, capacidades removidas, limite de memória de 384 MB e logs com rotação. Esses limites são configurações iniciais; ajuste ao volume real de servidores e canais. Não use `docker compose down -v` em uma instalação com dados que deseja preservar.

Backup online:

```sh
docker compose exec bot npm run backup
```

Os backups permanecem no volume. Liste e copie o arquivo escolhido para armazenamento externo privado:

```sh
docker compose exec bot ls -lh /app/backups
docker compose cp bot:/app/backups/NOME_DO_ARQUIVO.sqlite ./backup.sqlite
```

Para restaurar: pare o bot, preserve uma cópia do volume atual e restaure o snapshot como `/app/data/bot-ticket.sqlite` por um container de manutenção, com proprietário UID/GID 1000. Remova somente os arquivos laterais `bot-ticket.sqlite-wal` e `bot-ticket.sqlite-shm` da instalação parada, caso existam, após preservar o banco antigo. Não misture um snapshot com arquivos WAL de outra cópia. Inicie o bot e acompanhe os registros de recuperação.

## Linux com systemd

Instale Node.js 24.17+ da linha 24 e npm. O caminho do Node na unidade é `/usr/bin/node`; confirme com `command -v node` e ajuste `deploy/bot-ticket.service` se necessário. Os comandos abaixo são um roteiro para uma instalação nova:

```sh
sudo useradd --system --home-dir /opt/bot-ticket --shell /usr/sbin/nologin bot-ticket
sudo mkdir -p /opt/bot-ticket
```

Copie os arquivos do projeto para `/opt/bot-ticket`. Dentro dessa pasta:

```sh
sudo chown -R bot-ticket:bot-ticket /opt/bot-ticket
sudo -u bot-ticket npm ci --omit=dev --ignore-scripts
sudo -u bot-ticket cp .env.example .env
sudo -u bot-ticket mkdir -p data backups
```

Edite `.env` localmente e proteja o arquivo:

```sh
sudo chmod 600 .env
sudo -u bot-ticket npm run invite
sudo -u bot-ticket npm run commands:register
sudo -u bot-ticket npm run emojis:upload
sudo cp deploy/bot-ticket.service /etc/systemd/system/bot-ticket.service
sudo systemctl daemon-reload
sudo systemctl enable --now bot-ticket
sudo journalctl -u bot-ticket -f
```

Não execute o bot como root. A unidade permite escrita apenas em `data` e `backups`; o envio de ícones deve ser feito antes de iniciar ou fora da unidade. Para atualizar os IDs depois, execute o script como o usuário da aplicação e reinicie a unidade.

Backup:

```sh
cd /opt/bot-ticket
sudo -u bot-ticket npm run backup
```

Para restauração, pare a unidade, preserve o diretório `data` completo, substitua o banco por um snapshot íntegro e remova os arquivos laterais WAL/SHM antigos da instalação parada. Preserve as permissões de proprietário e reinicie. Um backup do SQLite não restaura canais apagados no Discord.

## Atualizações

1. Faça e copie um backup antes de atualizar.
2. Preserve `.env`, `data`, `backups` e os IDs reais de `config/emojis.json`.
3. Instale as dependências do lockfile e execute `npm run check` e `npm test` em uma cópia de validação.
4. Atualize o registro de comandos se as definições mudarem.
5. Reinicie uma única instância e verifique logs, painel e recuperação.

O código verifica `PRAGMA user_version`. Uma versão antiga do bot não deve abrir um banco com esquema mais recente. Backups e logs precisam de rotação definida pelo operador; não há exclusão automática de backups.

## Diagnóstico

| Situação | Verificação |
| --- | --- |
| Comandos não aparecem | Aplicação correta, escopo de registro, convite com `applications.commands` e permissões do usuário |
| Bot não inicia | Node 24.17+, token correto, ID da aplicação correspondente, diretório de dados gravável |
| Falha de permissões / código 50013 | Permissões do bot na categoria, canal e cargo; canal de registros privado; hierarquia do cargo do bot |
| Ticket fica em encerramento | Acesso aos registros e ao canal; o bot tenta completar novamente a cada minuto |
| Categoria cheia | Arquive em outra categoria ou exclua manualmente os atendimentos encerrados com o comando do bot |
| Ícones não aparecem | Execute `emojis:upload`, confira o arquivo efetivo da instalação, reinicie e publique novamente o painel |
| IA não responde | Chave, orçamento, modelo compatível, `AI_ENABLED`, preferência do servidor, artigos relevantes e cotas |
| Chamada não notifica a equipe | Cargo configurado precisa estar mencionável; a mensagem é registrada mesmo sem notificação |

Nunca publique `.env`, banco ou backups em repositório público. Gere outro token no Developer Portal se o atual for exposto.
