# ORION Media API — primeira fatia operacional

A API de mídia é um processo Node independente do Electron. O mesmo contrato pode ser consumido pelo cliente desktop e, nesta fase, por uma interface web local.

## Requisitos

- Node.js conforme o requisito do projeto (>=24.2 no manifesto raiz).
- `MEDIA_API_TOKEN` com pelo menos 32 caracteres.
- Não é necessária nenhuma chave paga para executar os testes de contrato.

## Iniciar no Windows PowerShell

```powershell
$bytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$env:MEDIA_API_TOKEN = [Convert]::ToBase64String($bytes)
$rng.Dispose()
$env:MEDIA_API_HOST = "127.0.0.1"
$env:MEDIA_API_PORT = "8787"
node 06-SERVIDOR-LOCAL/media-runtime.cjs
```

Abra `http://127.0.0.1:8787/` para usar o estúdio web local. Informe o mesmo token na tela de conexão. O token fica na memória da aba e segue no cabeçalho Bearer; não é gravado em localStorage.

## Rotas

| Método | Rota | Uso |
|---|---|---|
| GET | `/api/health` | Estado mínimo da API; não retorna segredos ou configuração interna. |
| POST | `/api/media/upload` | Upload binário de áudio/imagem com `Authorization: Bearer`, `X-Asset-Kind`, `X-File-Name` e MIME reconhecido. |
| GET | `/api/media/assets` | Lista assets do proprietário autenticado. |
| GET | `/api/media/assets/:id/content` | Entrega bytes do asset somente ao proprietário autenticado e após verificação de hash. |
| POST | `/api/media/jobs` | Enfileira um pipeline e retorna HTTP 202. Aceita `Idempotency-Key`. |
| GET | `/api/media/jobs/:id` | Consulta status/resultado do job do próprio usuário. |
| GET | `/api/media/jobs/:id/events` | Eventos de progresso via Server-Sent Events (SSE), consumidos por `fetch` com Bearer. |
| GET | `/api/media/library` | Lista jobs concluídos do próprio usuário. |

## Segurança e exposição

O modo local usa Bearer estático e identidade única `local-operator`; é adequado apenas para desenvolvimento/uso local controlado. A factory aceita um `authenticate(request)` injetado, que deve validar sessão/JWT e retornar `ownerId` para futura implementação multiusuária. O Bearer estático não é autenticação SaaS e não deve ser distribuído em um bundle web.

O bind padrão é `127.0.0.1`. Bind remoto exige `MEDIA_API_ALLOW_REMOTE=true` **e** uma função `authenticate(request)` injetada; a implementação standalone não ativa modo remoto. TLS deve terminar em proxy confiável. CORS usa uma allowlist de origens exatas; wildcard é rejeitado. O endpoint `/api/health` é público e deliberadamente mínimo.

A interface servida em `/studio/` é um cliente web local do mesmo runtime. Ainda não é um frontend SaaS público, não possui login multiusuário e não substitui a integração futura do cliente Electron com a mesma API.

## Provedores e fila

`media-providers-adapter.cjs` é uma fronteira de integração. O runtime padrão não configura provedores reais; solicitações de geração terminam com `MEDIA_PROVIDER_NOT_CONFIGURED` até adaptadores homologados serem injetados. Isso evita simular uma geração real ou enviar chamadas pagas sem configuração.

O executor desta primeira fatia é em processo e a persistência usa o `JsonStore` existente para metadados, enquanto binários ficam fora do JSON em `.orion/media/assets`. O contrato permite substituir o executor por Redis/BullMQ e os stores locais por PostgreSQL/object storage quando a implantação SaaS for construída; esses componentes externos ainda não estão instalados nem configurados.

## Validação

```powershell
pnpm check:media
pnpm test:media
```

Os testes usam adaptadores determinísticos/mocks. Eles validam contratos, segurança de uploads, autorização por proprietário, idempotência, progresso e recuperação de jobs, integridade de assets e rotas HTTP; não comprovam qualidade de geração de um provedor real. O executor local limita concorrência a 1 para preservar a consistência do JsonStore e não oferece cancelamento/retry automático de jobs interrompidos.
