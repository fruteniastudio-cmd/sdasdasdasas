# Bot ticket — instalação no Render

1. Extraia o ZIP. Envie seu conteúdo para a raiz do repositório GitHub, deixando `package.json`, `render.yaml`, `src/` e `scripts/` na raiz.
2. O bot precisa estar adicionado ao servidor do Discord antes da inicialização. O comando `npm run invite` gera o convite se você já tiver as variáveis configuradas em uma instalação local.
3. Crie ou configure um **Background Worker** com runtime **Node**, uma instância e plano pago de pelo menos 512 MB.
4. Use os comandos abaixo no formulário do Render.

| Campo | Valor |
| --- | --- |
| Root Directory | Vazio, com o `package.json` na raiz do GitHub |
| Build Command | `npm ci --omit=dev --ignore-scripts` |
| Start Command | `npm run start:render` |

5. Adicione um disco persistente com **Mount Path `/var/data`** e tamanho **1 GB**. O worker e o disco são recursos pagos no Render.
6. Em **Environment → Add variable → Import from .env**, importe `.env.render.example`. Preencha `DISCORD_TOKEN`, `DISCORD_CLIENT_ID` e `DISCORD_GUILD_ID` com seus valores reais no painel. Mantenha a IA desligada para a primeira inicialização.
7. Salve e faça o deploy. Aguarde `bot_ready` nos logs. No Discord, execute `/atendimento configurar` e `/atendimento painel`.

O comando `start:render` valida as variáveis, prepara os diretórios persistentes, registra os comandos, envia ou reutiliza os emojis e inicia o bot. Banco de dados, IDs dos emojis e backups ficam dentro de `/var/data`. A preparação interrompe a inicialização se uma etapa falhar, com diagnóstico nos logs.

## As três informações do Discord

| Variável | Onde obter |
| --- | --- |
| `DISCORD_TOKEN` | Developer Portal → sua aplicação → Bot → token do bot |
| `DISCORD_CLIENT_ID` | Developer Portal → sua aplicação → General Information → Application ID |
| `DISCORD_GUILD_ID` | Discord com Modo de desenvolvedor ativo → menu do servidor → Copiar ID do servidor |

Preencha segredos somente no Render ou em arquivo privado local. Nunca publique um `.env` preenchido no GitHub.

## Ativar a IA depois

Cadastre suas respostas com `/atendimento base adicionar`. No Render, preencha `OPENAI_API_KEY`, altere `AI_ENABLED=true` e mantenha `OPENAI_MODEL=gpt-6-luna` ou um modelo compatível disponível na sua conta. Após o redeploy, execute `/atendimento ia ativar:true`. O uso da API pode gerar cobrança.

## Configuração automática opcional

Se ainda não criou o serviço, **New → Blueprint** pode ler `render.yaml` e configurar worker, disco e valores padrão. Confira os recursos pagos antes de confirmar. O Render solicitará os valores de Discord. Para um serviço já criado manualmente, basta usar a tabela acima e importar as variáveis.

Referências: [workers](https://render.com/docs/background-workers), [variáveis](https://render.com/docs/configure-environment-variables) e [discos persistentes](https://render.com/docs/disks).
