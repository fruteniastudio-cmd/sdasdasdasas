# Arquitetura

## Decisões

JavaScript ESM sobre Node.js 24 e discord.js 14.28.1. Uma única dependência direta em produção. O SQLite nativo do Node dispensa compilação de módulos de banco, serviço externo e servidor HTTP. A IA usa `fetch` nativo com timeout e sem SDK adicional.

Os componentes V2 permitem cartões nativos com acento lavanda, divisores discretos, menu de setores, botões e formulários com rótulos. Os ícones são arquivos originais de 128 × 128 pixels, em cinza e lavanda, publicados como emojis da aplicação. Não há IDs preenchidos manualmente ou emojis Unicode substitutos.

## Fluxo

```mermaid
flowchart TD
  U[Cliente no Discord] --> G[Gateway: interações]
  G --> H[Handlers: validações e permissões]
  H --> S[TicketService: canais e ciclo do ticket]
  H --> A[AiService: seleção de resposta oficial]
  S --> D[(SQLite local / WAL)]
  A --> D
  A --> O[OpenAI Responses API]
  S --> C[Canais privados e registros]
  H --> V[Interface: componentes V2 e modais]
  R[Recuperação no início e a cada minuto] --> S
```

## Módulos

| Arquivo | Responsabilidade |
| --- | --- |
| `src/index.js` | Inicialização, intents, caches, eventos, manutenção e encerramento do processo |
| `src/config.js` | Validação de ambiente e limites |
| `src/db.js` | Esquema versionado, transações, persistência e limpeza |
| `src/commands.js` | Definições dos comandos slash |
| `src/handlers.js` | Roteamento de comandos, menus, botões e formulários |
| `src/permissions.js` | Acesso por servidor/canal, equipe e permissões do bot |
| `src/service.js` | Ciclo de tickets, permissões, painel e recuperação |
| `src/ai.js` | Busca local, cotas, request estruturado e validação da fonte |
| `src/ui.js` | Cartões, rótulos e uso centralizado de emojis |
| `src/locks.js` | Serialização por ticket e limite de interações em memória |
| `src/logger.js` | Logs JSON com campos permitidos e sem conteúdo de atendimento |
| `scripts/` | Inicialização para Render, registro de comandos, convite, envio de ícones, backup e análise sintática |

## Persistência e concorrência

```text
creating -> open -> closing -> closed
    |
    +-----> failed
```

O índice parcial de unicidade impede mais de um ticket ativo por cliente e servidor. A reserva acontece antes da criação do canal; o tópico identifica o ticket para recuperar a janela entre a criação no Discord e a gravação do ID local. Falhas sem canal liberam a reserva, mantendo o cooldown.

Atribuição de atendente usa atualização condicional no banco. Modificações do mesmo ticket compartilham uma trava assíncrona. O encerramento entra em `closing`, aplica acesso de leitura, grava o resumo no canal privado e só então passa para `closed`. Se uma etapa falhar, a manutenção tenta novamente. Falhas de rede com resposta incerta podem exigir verificação da equipe; a busca de mensagens recentes reduz duplicação, mas não promete entrega exatamente uma vez entre dois sistemas independentes.

No início e uma vez por hora, o bot verifica tickets abertos, recompõe controles sem ID persistido e sincroniza as permissões com a lista persistida. Controles apagados com ID ainda no banco são recriados quando uma ação do ticket atualiza a interface. A intenção de adicionar um participante é persistida antes da chamada ao Discord; se houver falha de rede, a sincronização conclui o acesso. Remoção revoga a permissão antes de remover o registro local. Alterações manuais nos acessos de tickets abertos podem ser substituídas por essa sincronização: gerencie participantes pelos comandos do bot.

## Segurança e economia

- Interações validam servidor, canal, situação do ticket e identidade; formulários revalidam a autorização no envio.
- Os canais não herdam acessos públicos da categoria. `@everyone` recebe negação de visualização e somente identidades autorizadas recebem acesso. Criação de threads é negada para os participantes.
- Menções são desabilitadas, exceto a chamada explícita do cargo da equipe. Conteúdo de usuários e artigos recebe escape de Markdown.
- Somente administradores com Gerenciar servidor editam a configuração e a base de conhecimento. Não há painel web público.
- Tokens e chaves ficam no ambiente. Logs aceitam apenas campos de diagnóstico; não gravam perguntas, texto de artigos ou respostas HTTP.
- O modelo apenas seleciona IDs de fontes candidatas do mesmo servidor. A aplicação verifica novamente se o artigo existe e mantém o texto cadastrado.
- Não há coleta contínua de mensagens, embeddings, busca externa, fila ilimitada de IA ou cache permanente de mensagens. Caches de membros e usuários e o mapa de rate limit têm tamanho limitado.
- Chamadas ao Discord usam a camada REST do discord.js para controle de rate limits. A manutenção é sequencial e não sobrepõe ciclos.

As operações locais e a autorização são cobertas por testes. A interpretação de linguagem natural depende do provedor e precisa de exemplos de validação da própria empresa antes de ativar a IA para clientes.

## Referências técnicas

- [Componentes do Discord](https://docs.discord.com/developers/components/reference)
- [Permissões do Discord](https://docs.discord.com/developers/topics/permissions)
- [Emojis da aplicação](https://docs.discord.com/developers/resources/emoji#list-application-emojis)
- [Responses e saídas estruturadas](https://developers.openai.com/api/docs/guides/structured-outputs)
- [Modelo padrão: GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna)
