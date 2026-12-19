# Validação da entrega

## Verificações executadas

Ambiente local: Windows, Node.js v24.24.0 e discord.js 14.28.1. As dependências foram instaladas pelo registro npm, com versão direta fixada e lockfile. Nenhuma credencial real foi usada.

| Verificação | Resultado |
| --- | --- |
| Análise sintática dos 25 arquivos JavaScript | Aprovada |
| Suíte automatizada com `node:test` | 74 testes aprovados, zero falhas e zero ignorados |
| Builders reais do discord.js para componentes V2 e modais | Layouts serializados e validados localmente |
| Comandos slash | Serialização, escopo de servidor e permissões padrão verificados |
| SQLite em arquivo real | Persistência após reabertura verificada |
| Backup com banco aberto e leitura do snapshot | Integridade SQLite `ok` e configuração preservada |
| Inicialização sem credenciais | Encerramento controlado antes de abrir o banco |
| `npm audit --omit=dev` | Zero vulnerabilidades conhecidas no momento da consulta |
| Imagem base oficial do Dockerfile | Tag `24.24.0-bookworm-slim` confirmada no registro |
| Ícone PNG | Inspeção visual de asset gerado a partir de SVG original |

A saída completa da última suíte está em [TESTES.tap](TESTES.tap).

## Cobertura dos testes

- Unicidade de tickets, cooldown, capacidade, transações, atribuição concorrente e ciclo de encerramento.
- Falha definitiva e resultado incerto na criação de canais; recuperação por tópico e coordenação com operações ainda em andamento.
- Retomada de encerramento interrompido, registro sem duplicação após persistência e arquivo indisponível.
- Adição e remoção de participantes, proteção do cliente e de bots e sincronização de acessos.
- Painel vigente e painel substituído; botões e modais sem autorização; canais e servidores incorretos.
- Isolamento da base de conhecimento entre servidores, limite de artigos e paginação dentro dos limites de texto do Discord.
- Cotas da IA por pessoa, servidor e dia UTC; concorrência limitada; nenhuma requisição sem fonte candidata.
- Recusa, JSON inválido, timeout, HTTP 429, resposta incompleta, fonte inválida e conhecimento revogado durante a consulta.
- Logs sem campos de segredos, escape de Markdown, bloqueio de menções automáticas e negação de criação de threads.

As chamadas externas são substituídas por doubles de teste determinísticos. SQLite, serialização dos builders e o CLI de backup são exercitados de verdade.

## Validações pendentes na instalação real

Não foram executados login no Discord, registro de comandos, upload de emojis, criação de canais reais ou requisições pagas à OpenAI, pois não há token ou chave configurados. A suíte não mede a qualidade de interpretação de um modelo real.

Docker não está instalado neste ambiente. O Dockerfile, Compose e a unidade systemd foram fornecidos e revisados, mas não tiveram execução de container ou serviço Linux aqui.

Antes de abrir a central aos clientes, faça a homologação no seu servidor:

1. Instale, registre comandos, envie os ícones e configure a central conforme o README.
2. Entre com uma conta de cliente e confirme que outra conta sem permissão não enxerga o canal.
3. Exercite setor, formulário, atribuição exclusiva, participantes e chamada da equipe.
4. Reinicie com um ticket aberto e confirme a persistência e o funcionamento dos botões.
5. Cadastre artigos reais, habilite a IA e experimente dúvidas respondíveis, ambíguas e fora da base.
6. Encerre, confirme a preservação do histórico e verifique o resumo no canal privado de registros.
7. Teste exclusão somente em um ticket descartável e confirme o requisito de digitar o número correto.
8. Gere um backup e guarde uma cópia privada fora da máquina do bot.

Esta entrega fornece código funcional e preparação de hospedagem. A ativação em produção depende da configuração e da homologação dessas integrações reais.
