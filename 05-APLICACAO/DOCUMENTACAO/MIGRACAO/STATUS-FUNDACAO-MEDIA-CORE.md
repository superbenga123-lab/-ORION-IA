# Status da migração — Fundação do Media Core

**Data:** 2026-12-07  
**ADR:** docs/ADR-007-HYBRID-PLATFORM-MEDIA-CORE.md  
**Etapa:** Fase 0 — contrato e orquestração inicial.

## Entregue nesta etapa

- Contrato de jobs versionado (schemaVersion: 1) com tipos, estados, validação de entrada, digest SHA-256 e validação técnica de outputs.
- Campos sensíveis (API key, token, authorization, password, secret e credential) são rejeitados em parâmetros recebidos.
- MediaJobStore separado do histórico de chat, com arquivos por UUID sob raiz de dados gerenciada e leitura limitada.
- MediaProviderRegistry anuncia somente adaptadores realmente registrados.
- MediaPipelineOrchestrator exige grant one-shot com approvalId, consumed=true e digest SHA-256 calculado sobre pedido + provedor + modelo + estimativa de custo; rejeita replay local do approvalId, publica eventos, registra progresso e sanitiza falhas. O UserApprovalService com consumo durável ainda precisa ser integrado antes de habilitar clientes reais.
- Recuperação segura: jobs queued podem retornar à fila; jobs processing após queda são marcados para reconciliação e nunca reenviados automaticamente.
- Catálogo inicial dos dez workflows Freebeat. O registro é marcado como catálogo; os arquivos SKILL.md originais não estão presentes no repositório conectado.

## Limites deliberados

- Nenhum provedor real de música, imagem ou vídeo está conectado.
- Nenhuma chamada paga ou upload externo foi executado.
- Ainda não há MediaAssetStore, API HTTP, cliente Web, IPC de mídia, timeline, análise musical, render ou FFmpeg nesta etapa.
- A integração ao Composition Root será feita quando a fachada e os casos de uso estiverem definidos para ambos os transportes.
- SaaS multi-tenant permanece capacidade arquitetural futura, não serviço publicado.

## Validação isolada

Ambiente disponível para esta validação: Node.js v22.16.0. O manifesto raiz do projeto exige Node.js >=24.2; portanto, os resultados abaixo verificam a lógica isolada, mas não substituem a validação na versão oficial do projeto.

- node --check nos quatro módulos CommonJS e no arquivo de teste: aprovado.
- node --test 05-APLICACAO/tests/media-core-foundation.test.cjs: 8/8 aprovados, incluindo vínculo de custo/provedor/modelo e rejeição de replay da mesma autorização.
- Testes usam armazenamento temporário e adaptador fixture; não exercitam Electron safeStorage/DPAPI, provedor externo, API pública, banco de dados, hardware ou instalação Windows.

## Próxima etapa

Implementar MediaAssetStore e importação segura de áudio/imagem sob diretório gerenciado, incluindo limite de tamanho, verificação de MIME/conteúdo, hash, original imutável, manifests versionados e integração planejada com ProjectTrashService.
