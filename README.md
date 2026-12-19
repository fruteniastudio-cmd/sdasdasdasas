# Bot ticket

Central de atendimento para Discord com canais privados, componentes interativos e IA opcional baseada nas respostas oficiais da equipe. Toda a interface usa português brasileiro, paleta lavanda e cinza e ícones próprios.

## O que está implementado

- Painel com menu de setores: Suporte, Comercial e Financeiro; abertura por modal ou `/ticket abrir`.
- Um atendimento ativo por cliente e servidor; cooldown persistente e proteção contra ações concorrentes.
- Canais com acesso explícito para cliente, equipe, bot e até 10 participantes adicionados pela equipe.
- Atribuição de atendente, chamada da equipe, encerramento com motivo, histórico preservado e exclusão com confirmação escrita.
- Categoria opcional de arquivo; registros de encerramento em canal privado.
- Base de até 100 respostas oficiais por servidor, com cadastro e edição por modal.
- IA com consentimento no formulário, resposta privada, seleção de resposta oficial e opção de chamar a equipe.
- SQLite com WAL, recuperação de operações interrompidas, backup consistente e limites diários de IA.
- Ícones PNG/SVG originais e envio automático como emojis da aplicação; IDs reais centralizados em `config/emojis.json`.
- Hospedagem com Docker Compose ou systemd, sem banco ou servidor web separado.

## Instalação local

Use **Node.js 24.17 ou superior da linha 24**, com npm. Execute dentro da pasta do projeto:

```sh
npm ci
```

Copie `.env.example` para `.env`:

```powershell
# Windows / PowerShell
Copy-Item .env.example .env
```

```sh
# Linux / macOS
cp .env.example .env
```

No [Discord Developer Portal](https://discord.com/developers/applications), crie sua aplicação e seu bot. Preencha **somente no arquivo `.env` local**:

```dotenv
DISCORD_TOKEN=
DISCORD_CLIENT_ID=
DISCORD_GUILD_ID=
```

Use os valores reais da sua aplicação e do servidor. Não envie o token por mensagem. `DISCORD_GUILD_ID` registra os comandos imediatamente no servidor escolhido; deixe vazio para registro global. O registro substitui os comandos deste projeto no escopo escolhido: use uma aplicação dedicada ao Bot ticket.

O bot utiliza apenas o intent `Guilds`. Não habilite Message Content, Server Members ou Presence. O campo **Interactions Endpoint URL** deve ficar vazio, pois o bot recebe interações pelo Gateway.

```sh
npm run invite
```

Abra o link gerado e autorize o bot no servidor. O convite pede Ver canais, Enviar mensagens, Ler histórico, Inserir links, Anexar arquivos, Gerenciar canais e Gerenciar permissões/cargos. A permissão de gerenciar permissões é necessária para os acessos privados; o código não cria nem edita cargos do servidor. Administrador não é solicitado.

```sh
npm run commands:register
npm run emojis:upload
npm start
```

O envio dos emojis é feito uma vez por aplicação. O script reutiliza os ícones já existentes e salva os IDs retornados pelo Discord; pode ser executado novamente após falhas. Sem IDs configurados, os controles continuam utilizáveis com rótulos de texto. Reinicie o bot e publique novamente o painel após mudar ícones.

## Configuração no Discord

1. Crie uma categoria para tickets, um cargo para atendentes e um canal de registros privado. Negue **Ver canal** para `@everyone` nos registros e permita somente equipe e bot; confira também as permissões de outros cargos.
2. Opcionalmente crie outra categoria para os atendimentos encerrados.
3. Execute `/atendimento configurar categoria:… equipe:… registros:… arquivo:…`.
4. Execute `/atendimento painel canal:…` no canal público desejado.

O bot valida as permissões antes de salvar a configuração. Repetir a publicação no mesmo canal atualiza o painel existente. Mover o painel desativa o painel anterior. Para trocar o cargo da equipe, encerre e exclua os canais de tickets existentes primeiro; isso evita deixar históricos com o cargo antigo.

## Comandos

| Comando | Acesso / comportamento |
| --- | --- |
| `/ticket abrir setor` | Qualquer membro; formulário de abertura |
| `/ticket meu` | Link para o próprio atendimento ativo |
| `/ticket ajuda` | Participantes do ticket; pergunta com consentimento para IA |
| `/ticket equipe` | Participantes do ticket; registra uma chamada à equipe |
| `/ticket assumir` | Equipe; atribuição exclusiva do atendente |
| `/ticket adicionar usuario` | Equipe; concede acesso a outro membro do servidor |
| `/ticket remover usuario` | Equipe; remove um participante extra |
| `/ticket encerrar` | Cliente ou equipe; motivo obrigatório e histórico preservado |
| `/ticket excluir` | Equipe; apenas encerrados e registrados, com confirmação `EXCLUIR número` |
| `/atendimento configurar` | Gerenciar servidor; define categoria, equipe, registros e arquivo opcional |
| `/atendimento painel` | Gerenciar servidor; publica ou atualiza o painel |
| `/atendimento status` | Gerenciar servidor; configuração, contadores e memória reais |
| `/atendimento ia ativar` | Gerenciar servidor; preferência de IA do servidor |
| `/atendimento base adicionar` | Gerenciar servidor; modal de resposta oficial |
| `/atendimento base editar id` | Gerenciar servidor; edita um artigo do próprio servidor |
| `/atendimento base listar pagina` | Gerenciar servidor; lista paginada dos IDs |
| `/atendimento base excluir id` | Gerenciar servidor; remove um artigo |

Os botões **Assumir**, **Chamar equipe**, **Ajuda com IA** e **Encerrar** aplicam as mesmas verificações. Participantes extras não podem encerrar o ticket do cliente. Administradores do Discord sempre podem acessar canais, conforme o funcionamento da plataforma.

O chamado da equipe permite menção apenas ao cargo configurado. Para receber notificações, esse cargo precisa ser mencionável; o bot não solicita permissão de mencionar todos.

## Ativar a IA

Os tickets funcionam com `AI_ENABLED=false`. Para habilitar a integração real com a OpenAI:

1. Cadastre respostas oficiais usando `/atendimento base adicionar`. Use títulos claros e inclua termos pelos quais o cliente pesquisaria. Não há artigos fictícios pré-carregados.
2. Preencha no `.env`:

   ```dotenv
   AI_ENABLED=true
   OPENAI_API_KEY=
   OPENAI_MODEL=gpt-6-luna
   ```

3. Reinicie o processo e execute `/atendimento ia ativar:true`.

O [modelo padrão documentado](https://developers.openai.com/api/docs/models/gpt-6-luna) suporta Responses API, Structured Outputs e `reasoning.effort=none`. Outro modelo precisa suportar esses parâmetros e estar disponível na sua conta. A API pode gerar cobranças; configure também o orçamento e os limites do projeto no provedor.

A busca é local e envia no máximo três artigos candidatos junto com **a pergunta digitada**. Não envia automaticamente a conversa, anexos, IDs de membros ou o histórico do ticket. A requisição usa `store:false`; a retenção do provedor segue as políticas da sua conta, sem promessa de retenção zero.

A IA seleciona um artigo que responda integralmente à pergunta. O texto exibido é exatamente a resposta oficial cadastrada, com formatação segura. Se não houver artigo adequado, houver recusa, resposta inválida, indisponibilidade ou alteração do artigo durante a consulta, o bot oferece **Chamar equipe**. Esse botão efetiva o chamado; a indicação por si só não notifica ninguém. O modelo não pode executar ações administrativas ou financeiras.

Por padrão: 10 consultas por pessoa/dia UTC, 100 por servidor/dia UTC, duas requisições simultâneas e intervalo de 15 segundos por pessoa. Tentativas enviadas ao provedor contam para a cota mesmo se houver falha, evitando repetição de cobranças incertas. Sem artigo candidato, nenhuma chamada externa é feita e nenhuma cota é usada.

## Histórico, dados e limites

Encerrar torna o canal somente leitura para cliente, participantes e equipe sem Administrador. A categoria de arquivo é usada quando disponível; se estiver cheia, o canal é encerrado no local atual. **As mensagens continuam no próprio Discord. Não há exportação de transcrições nem cópia local da conversa.** Excluir o canal remove esse histórico definitivamente; o resumo do encerramento fica nos registros.

Assunto e descrição de abertura são removidos do banco após o encerramento. O banco mantém IDs, participantes, eventos de auditoria e motivo de encerramento enquanto o canal existir. Após excluir o canal, esses registros são elegíveis para remoção depois de `RETENTION_DAYS`, contados desde o encerramento. As cotas antigas de IA são limpas após sete dias. Artigos e configurações permanecem até edição ou remoção administrativa. A política do banco não apaga mensagens nem backups do Discord.

O projeto usa **um processo e uma réplica por arquivo SQLite em disco local**. Não execute instâncias concorrentes ou use SQLite em NFS. Há limite de 45 tickets ativos por servidor; categorias do Discord comportam até 50 canais. Organize ou exclua os canais encerrados para manter espaço. Para volumes maiores, a camada `Store` pode ser substituída por um banco compartilhado e uma fila, com nova validação de concorrência.

## Testes e operação

```sh
npm run check
npm test
npm audit --omit=dev
npm run backup
```

O backup é salvo em `backups/` usando a API de backup do SQLite, inclusive com o bot ativo. Copie backups para armazenamento privado e mantenha uma política de rotação. Para restauração e hospedagem, consulte [HOSPEDAGEM.md](docs/HOSPEDAGEM.md).

Para hospedar no Render, siga [COMECE-PELO-RENDER.md](COMECE-PELO-RENDER.md): o comando `npm run start:render` prepara e inicia o bot, e `.env.render.example` contém as variáveis para importar pelo painel. A [configuração detalhada](docs/RENDER.md) explica o worker e o disco persistente. O arquivo `render.yaml` também permite criar o serviço por Blueprint.

Veja também [a arquitetura](docs/ARQUITETURA.md) e [o relatório de validação](docs/VALIDACAO.md). A validação local não substitui a homologação no seu servidor real. Credenciais não são distribuídas com o projeto.
