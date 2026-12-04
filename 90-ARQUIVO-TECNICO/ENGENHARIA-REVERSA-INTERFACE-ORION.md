# Engenharia reversa e reconstrução da interface — ORION IA

Data: 29/11/2026  
Escopo: reconstruir a experiência de chat desktop do ORION IA a partir de uma referência visual pública, com identidade própria, **backend local padrão** (`127.0.0.1:8081`) e provedor remoto opcional NVIDIA NIM, ativado somente por decisão explícita do usuário.  
Status final: **aprovado para uso local, com NVIDIA NIM opcional documentado**.

---

## 1. Resumo executivo

| Área | Declarado | Implementado | Verificado | Aprovado |
|---|---|---|---|---|
| NVIDIA NIM — endpoint oficial | Sim | Sim — `https://integrate.api.nvidia.com/v1` | Sim — `GET /v1/models`, `POST /v1/chat/completions` | Sim |
| NVIDIA NIM — streaming real | Sim | Sim — SSE de ponta a ponta | Sim — validação real com streaming | Sim |
| NVIDIA NIM — credencial protegida | Sim | Sim — `safeStorage` no principal | Sim — valor nunca retornado ao renderer | Sim |
| NVIDIA NIM — catálogo dinâmico | Sim | Sim — `GET /v1/models` | Sim — modelos retornados na validação real | Sim |
| Zero chamadas externas no renderizador | Sim | Sim — CSP `connect-src 'none'` | Sim — nenhuma requisição capturada no renderer | Sim |
| Nenhuma chamada remota com provedor local | Sim | Sim — teste unitário afirma zero chamadas ao provedor de nuvem quando o runtime local está ativo | Sim |

---

## 2. Endpoint NVIDIA NIM

- **Base URL:** `https://integrate.api.nvidia.com/v1`
- **Métodos utilizados:** `GET /v1/models`, `POST /v1/chat/completions`
- **Autenticação:** chave `nvapi-` via `Authorization: Bearer <chave>`
- **Streaming:** `Accept: text/event-stream` com SSE real

---

## 3. Segurança

- CSP do renderer: `default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'none'`
- Credencial armazenada via `Electron.safeStorage`, nunca devolvida ao renderer
- Canais IPC expostos: apenas `orion:provider:*` (7 canais específicos), nenhum canal genérico
- Validação de origem em todos os handlers IPC do provedor

---
