# R02 — Matriz de provedores, modelos e integrações

**Referência:** main @ ddd247387218655ea1014d24bfcf4ef16c2324e7  
**Testes live / requests externos:** nenhum executado nesta auditoria.  
**Credenciais:** nenhum segredo foi lido ou registrado.

## 1. Provedores de modelos

O serviço `05-APLICACAO/services/cloud-provider-service.cjs` contém oito registros de integração externa: sete provedores nomeados (NVIDIA NIM e seis outros provedores nomeados) e um adaptador genérico de endpoint OpenAI-compatible. O adaptador é um tipo de integração/protocolo configurável, não um fornecedor comercial. A camada Main `01-INTERFACE/main.js` valida somente `providerId === 'nvidia'`; a shell PRO define apenas `local` e `nvidia`. Um registro no serviço não implica que a integração esteja selecionável no runtime ativo.

| Provedor ou adaptador | Configuração no serviço | Forma de acesso encontrada | Estado no runtime ativo | Classe R02 |
|---|---|---|---|---|
| NVIDIA NIM | Endpoint https://integrate.api.nvidia.com/v1; prefixo nvapi- | OpenAI-compatible models/chat + SSE; API key | Único remoto permitido no Main e shell PRO | IMPLEMENTADO E EXPOSTO; live NOT RUN |
| Groq | https://api.groq.com/openai/v1; prefixo gsk_ | OpenAI-compatible | Main/UI não permitem selecionar | PARCIAL / NÃO EXPOSTO |
| Google Gemini | https://generativelanguage.googleapis.com/v1beta/openai; prefixo AIza | Model list nativo com x-goog-api-key, fallback compatível | Main/UI não permitem selecionar | PARCIAL / NÃO EXPOSTO |
| OpenRouter | https://openrouter.ai/api/v1; prefixo sk-or-v1- | OpenAI-compatible | Main/UI não permitem selecionar | PARCIAL / NÃO EXPOSTO |
| Cloudflare Workers AI | https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1; exige Account ID | OpenAI-compatible + account id | Main/UI não permitem selecionar | PARCIAL / NÃO EXPOSTO |
| Mistral | https://api.mistral.ai/v1 | OpenAI-compatible | Main/UI não permitem selecionar | PARCIAL / NÃO EXPOSTO |
| Cohere | https://api.cohere.ai/compatibility/v1 | OpenAI-compatible, fallback catálogo nativo em api.cohere.ai/v1/models | Main/UI não permitem selecionar | PARCIAL / NÃO EXPOSTO |
| Adaptador genérico OpenAI-compatible (endpoint configurável) | URL base configurável; exige HTTPS | Adaptador de protocolo; não identifica um fornecedor comercial específico | Main/UI não permitem selecionar | ADAPTADOR GENÉRICO / NÃO EXPOSTO |

**Achado P2:** o texto de 01-INTERFACE/index.html anuncia todos os provedores, mas a shell PRO e o Main não os habilitam. Alinhar anúncio à capacidade atual ou, em fase futura autorizada, implementar uma superfície completa e testada.

## 2. Segurança do tráfego remoto

O serviço CJS:
- exige URL HTTPS, sem userinfo, query ou fragment;
- bloqueia localhost/endereços internos;
- em modo de resolução segura, obtém DNS all:true, rejeita endereços locais e fixa o socket aos IPs previamente validados, mantendo hostname/SNI;
- rejeita redirects, aplica no-store, limita tamanho de resposta e timeout;
- mascara chaves nas mensagens;
- implementa streaming SSE e cancelamento por AbortSignal;
- mantém autorizações remotas voláteis por provedor/modelo/sessão.

Essas defesas foram inspecionadas estaticamente; não houve teste contra endpoints reais. A implementação de requireRemoteDns depende da configuração/runtime do serviço e não foi validada por request real.

## 3. Credenciais e consentimento

- safeStorage é injetado pelo Main e usado quando isEncryptionAvailable() retorna true.
- Fallback session-only mantém chave em memória, sem persistir chave cifrada.
- O serviço remove autorizações antigas após rotação de chave e no dispose().
- Consentimento remoto é mantido em Map de memória com sessionId; a seleção persistida não concede autorização na nova sessão.
- O renderer recebe dados públicos/mascarados; a chave não volta no status público.
- 07-CONFIGURACOES/provedores-nuvem.json é excluído do Git por .gitignore; não foi lido.
- Testes ativos de credencial usam fakeSafeStorage e fetch mock. Não validam o backend criptográfico Windows nem autenticam contra os provedores.

**Limite da trust boundary:** a chamada providerSelect transmite consent:boolean da shell para Main. Main autentica sender/frame/origem e valida tipo booleano, mas a autorização não depende de confirmação nativa independente no Main. O fluxo normal mostra confirmação no renderer. Uma shell comprometida teria capacidade de chamar a bridge autorizada com consent:true. Risco estático P2, sem exploração demonstrada a partir de página externa.

## 4. Local llama.cpp / GGUF

| Item | Evidência | Estado |
|---|---|---|
| llama-server | 01-INTERFACE/main.js / 06-SERVIDOR-LOCAL/process-supervisor.cjs | Código presente |
| Binário | Caminho 03-MOTOR-IA/llama.cpp/llama-b12681-bin-win-cpu-x64/llama-server.exe | Não está na árvore; .gitignore exclui |
| GGUF | 02-MODELOS | Diretório excluído pelo .gitignore; presença local desconhecida |
| ModelCatalog | Serviço CJS | Implementado para listar GGUF |
| API local | 127.0.0.1:8081 | Cliente/supervisor implementados |
| GPU | --n-gpu-layers 0 | CPU-only nesta configuração |
| Live | PID, health, carregamento, geração | NOT RUN |

## 5. MCP filesystem

| Item | Evidência | Estado |
|---|---|---|
| Dependência | 03-MOTOR-IA/mcp-filesystem/package.json, @modelcontextprotocol/server-filesystem ^2.4.0 | Manifest presente |
| Config | 03-MOTOR-IA/mcp-filesystem.json | Comando/path absolutos D:; read-only; confine roots |
| Host CJS | 05-APLICACAO/services/mcp-host.cjs | Implementado; stdio; shell false; env allowlist |
| Ferramentas | MCP read-only + native writes via WriteService | Contrato estático |
| node_modules | Ignorado pelo Git | Não está no snapshot |
| Processo/handshake | MCP initialize/tools/list | NOT RUN |

## 6. Tool Registry

Registry de desenvolvimento lista 13 ids. Política declara allowArbitraryArguments=false, allowShell=false, allowExecutablesOutsideD=false, timeout máximo 15s, output máximo 32 KiB e SHA-256 pinning.

Todos os caminhos de executáveis no registry dev apontam para D:\ORION IA\... e dependem de toolchains portáteis não versionadas. registry-installed.json tem os mesmos 13 ids com path vazio e enabled:false. Nenhum executável foi verificado ou iniciado.

## 7. Conclusão de integrações

Não classificar provedor como testado com base em registro ou manifest. Nenhum provedor recebeu request real nesta rodada. NVIDIA NIM é integração remota implementada e exposta; llama-server e MCP possuem código/config, mas estão sem execução observada. Os demais provedores estão parcialmente preparados no serviço, não expostos pela UI/Main ativa.