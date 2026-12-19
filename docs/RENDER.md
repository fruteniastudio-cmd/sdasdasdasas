# Configuração no Render

O serviço adequado é um **Background Worker**, pois o bot mantém uma conexão de saída com o Discord e não atende HTTP. Use um plano pago com disco persistente: o sistema de arquivos comum do Render é temporário e perderia o SQLite em reinícios e deploys. Mantenha somente uma instância.

## Preenchimento manual

Em **New → Background Worker**, conecte o repositório do GitHub e use:

| Campo | Valor |
| --- | --- |
| Name | `bot-ticket` |
| Language / Runtime | `Node` |
| Branch | A branch que contém o projeto |
| Root Directory | Vazio se `package.json` está na raiz; caso contrário, o caminho da pasta que contém esse arquivo |
| Build Command | `npm ci --omit=dev --ignore-scripts` |
| Start Command | `npm run start:render` |
| Instance Type | Menor plano pago disponível, com 512 MB de RAM |
| Instances | `1` |

O inicializador valida as variáveis, prepara o armazenamento persistente, registra os comandos e carrega os IDs reais de emojis. Os ícones existentes na aplicação são reutilizados. Depois ele inicia o bot no mesmo processo Node, com tratamento de encerramento.

Em **Environment**, cadastre:

```dotenv
NODE_VERSION=24.24.0
NODE_ENV=production
DISCORD_TOKEN=SEU_TOKEN_REAL
DISCORD_CLIENT_ID=ID_REAL_DA_APLICACAO
DISCORD_GUILD_ID=ID_REAL_DO_SERVIDOR
DATABASE_PATH=/var/data/bot-ticket.sqlite
EMOJIS_PATH=/var/data/config/emojis.json
BACKUP_DIRECTORY=/var/data/backups
AI_ENABLED=false
```

Substitua os três valores de Discord pelos seus valores reais. Armazene o token somente no painel de variáveis do Render. `DISCORD_GUILD_ID` é usado para publicar os comandos diretamente no servidor escolhido; pode ser omitido para registro global.

O arquivo `.env.render.example` inclui todas as variáveis com os padrões do projeto. Você pode importá-lo em **Environment → Add variable → Import from .env** e preencher os valores reais pelo painel, antes de salvar e fazer deploy. O guia resumido está em `COMECE-PELO-RENDER.md` na raiz do projeto.

Em **Advanced → Add Disk**, ou na página **Disks** do serviço:

| Campo | Valor |
| --- | --- |
| Name | `bot-ticket-data` |
| Mount Path | `/var/data` |
| Size | `1 GB` |

O valor de `DATABASE_PATH` deve ficar dentro desse mount path. O disco só está disponível durante a execução: não inicialize o banco no Build Command ou em Pre-Deploy.

Depois do deploy, aguarde o evento `bot_ready` nos logs. O bot já deve estar adicionado ao servidor com os escopos `bot` e `applications.commands`; se ainda não estiver, execute `npm run invite` no Shell do serviço e abra o link gerado. No Discord, execute `/atendimento configurar` e `/atendimento painel` conforme o README.

## IA opcional

Depois de cadastrar respostas oficiais no Discord, adicione ou altere:

```dotenv
AI_ENABLED=true
OPENAI_API_KEY=SUA_CHAVE_REAL
OPENAI_MODEL=gpt-6-luna
```

Salve as variáveis, faça o redeploy e execute `/atendimento ia ativar:true`. A integração depende de acesso ao modelo e orçamento na sua conta OpenAI.

## Blueprint opcional

O arquivo `render.yaml` contém a mesma configuração. Para usá-lo, coloque-o junto ao `package.json` na raiz do repositório e crie um **New → Blueprint**. Confira os recursos pagos antes de confirmar a criação. Os segredos serão solicitados pelo Render. Se o projeto estiver em uma subpasta de um repositório maior, ajuste `rootDir` no serviço e selecione a localização correta do Blueprint.

Somente arquivos sob `/var/data` persistem. Com as variáveis acima, `npm run backup` salva em `/var/data/backups`, os IDs reais ficam em `/var/data/config/emojis.json` e o SQLite fica em `/var/data/bot-ticket.sqlite`. Copie regularmente os backups para armazenamento privado fora do serviço. Os emojis pertencem à aplicação Discord e o inicializador recarrega seus IDs quando necessário.

Configuração conferida na documentação; nenhum serviço Render foi criado ou cobrado nesta sessão.

Referências: [Background Workers](https://render.com/docs/background-workers), [discos persistentes](https://render.com/docs/disks), [versão do Node](https://render.com/docs/node-version) e [Blueprints](https://render.com/docs/blueprint-spec).
