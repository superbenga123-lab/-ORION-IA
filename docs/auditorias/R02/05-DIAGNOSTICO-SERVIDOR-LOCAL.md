# R02 — Diagnóstico do servidor local e processos

**Estado geral:** implementação/configuração identificadas; inicialização operacional não observada.

## 1. Servidor local principal

| Elemento | Valor encontrado | Estado |
|---|---|---|
| Engine | llama.cpp `llama-server.exe` | Configurado no código |
| Porta | 8081 | Configuração estática |
| Bind | `127.0.0.1` | Explícito no comando de inicialização |
| Base URL | `http://127.0.0.1:8081` | Exposta no status Main |
| Modelo | GGUF selecionado no ModelCatalog | Requer arquivo externo |
| Contexto | 8192 | Configurado |
| Threads | 8 | Argumento de processo |
| GPU layers | 0 | CPU-only nesta configuração |
| Health | `GET /health` | Implementado no client/supervisor |
| Auth | token aleatório por processo, Bearer | Implementado |
| Retry/recovery | até 3 tentativas, atraso de 1200ms | Implementado no supervisor |
| Ready timeout | 180000ms | Implementado |
| Métricas | GPU null, CPU/memória sem provider | Não expostas |

**Arquivos:** `06-SERVIDOR-LOCAL/process-supervisor.cjs`, `http-client.cjs`, `01-INTERFACE/main.js`, `05-APLICACAO/services/local-runtime-controller.cjs`.

## 2. Processo e isolamento

O supervisor inicia o executável com argumentos separados (sem shell composition), incluindo:
`-m <model>`, `--host 127.0.0.1`, `--port 8081`, `--ctx-size 8192`, `--parallel 1`, `--threads 8`, `--n-gpu-layers 0`, `--jinja`.

O processo recebe `LLAMA_API_KEY` criado pelo supervisor e é tratado como filho owned-by-app. Se encontrar serviço existente na porta sem credencial que prove propriedade desta instância, o supervisor não assume nem encerra o serviço desconhecido. Stop exige que o processo seja owned-by-app e confirma o estado após encerramento.

### Achado de ambiente herdado — P2

A configuração do spawn do llama-server usa `env: { ...process.env, LLAMA_API_KEY: this.token }`. Isso herda todas as variáveis do processo Electron (p.ex. env de desenvolvimento/credenciais que eventualmente estejam definidas). A aplicação tem um padrão melhor em `McpHost.buildChildEnv()`, que usa allowlist e bloqueia nomes contendo API_KEY/TOKEN/SECRET/PASSWORD/AUTH etc. Recomenda-se aplicar o mesmo princípio ao servidor local numa fase de correção autorizada. R02 não altera o comportamento.

## 3. HTTP API local

O cliente `06-SERVIDOR-LOCAL/http-client.cjs` restringe a URL base para `http://127.0.0.1:` e só reconhece operações predefinidas:
- `GET /health`
- `GET /tools`
- `POST /tools`
- `GET /v1/models`
- `POST /v1/chat/completions`

O tráfego usa Authorization Bearer, limites para request/response, timeout por operação, rejeição de redirects, SSE e sanitização de mensagens. O renderer tem `connect-src 'none'`; não estabelece conexão HTTP diretamente.

Não foi inspecionada a implementação interna do binário llama.cpp nem validado comportamento CORS do upstream; não inferir política CORS somente pelo cliente.

## 4. MCP filesystem

- `03-MOTOR-IA/mcp-filesystem/package.json` declara `@modelcontextprotocol/server-filesystem ^2.4.0`.
- `03-MOTOR-IA/mcp-filesystem.json` configura caminho absoluto do Node portátil e do entry do MCP em `D:\ORION IA\...`, timeout 30s, modo `--read-only`, `--confine-roots D:\ORION IA`.
- `McpHost` do CJS executa por stdio/JSON-RPC, `shell:false`, `windowsHide:true`; argumentos são path entry + flags read-only/confine roots; ambiente é filtrado por allowlist.
- O Main/Composition usa ToolBroker e McpGateway; ferramentas MCP são filtradas como read-only.
- `node_modules` do MCP é ignorado pelo Git e não aparece no snapshot. Não foi iniciado ou testado nesta sessão.

## 5. Portas, processos e falhas

- Porta 8081 é a porta do llama-server.
- MCP usa stdio e não expõe TCP próprio nesse caminho.
- Não foi identificada uma API WebSocket separada no código examinado.
- Processo server detecta ready por health; retry e stopOwned são implementados.
- Não foram observados conflitos reais de porta, crash, retry, restart ou shutdown.
- Nenhum PID, bind de socket, netstat, log ou health response do equipamento foi coletado.

## 6. Matriz de estado

| Item | Código presente | Configuração | Iniciado | Operacional/testado R02 |
|---|---|---|---|---|
| llama-server | Sim | 8081/loopback/CPU | DESCONHECIDO | NOT RUN |
| GGUF | Requer arquivo externo | D:.../02-MODELOS | DESCONHECIDO | NOT RUN |
| MCP filesystem | Host/client presente | Manifest + JSON | DESCONHECIDO | NOT RUN |
| NIM HTTPS | CloudProviderService presente | Endpoint oficial no código | NÃO executado | NOT RUN |
| ToolManager subprocessos | Registry e spawn presente | 13 paths dev, installed registry desabilitado | DESCONHECIDO | NOT RUN |

**Critério para próxima homologação:** executar no Windows com perfil de teste, registrar PID, bind, portas, hash do binário, health, auth, timeout/recovery, falha de shutdown e ausência de conexões remotas indevidas. Não instalar/alterar componentes durante essa R02.