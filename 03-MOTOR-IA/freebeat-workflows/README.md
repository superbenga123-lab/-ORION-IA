# Catálogo Freebeat — integração ORION Media Studio

Este diretório registra os identificadores e as responsabilidades dos workflows Freebeat descritos nos materiais de migração fornecidos. O catálogo inclui dez entradas: nove skills criativas e o contrato de resultados de tarefas.

## Proveniência e limite desta importação

O arquivo original `freebeat-plugin-main.zip`, seus `SKILL.md`, `references/*.md` e `mcp.json` não estavam disponíveis como arquivos nesta sessão de implementação. Portanto:

- `catalog.json` registra os nomes e as finalidades descritas nos materiais recebidos.
- Nenhum texto de skill foi inventado nem apresentado como cópia do pacote original.
- Nenhuma ferramenta MCP foi ativada sem o manifesto de origem.
- Apenas `freebeat-task-results` tem nesta branch uma adaptação de contrato executável: `contracts/task-result-schema.cjs`.
- As outras nove entradas permanecem catalogadas, mas não conectadas a provedores executáveis.

Quando o ZIP original for disponibilizado, importar os documentos preservando licença, proveniência e versão; em seguida, criar testes de contrato para cada workflow antes de habilitar sua execução.

## Workflows catalogados

| ID | Responsabilidade descrita | Estado |
|---|---|---|
| `freebeat-music-creation` | Música a partir de prompt, letra ou áudio de referência | Catalogado; sem adaptador real |
| `freebeat-image-studio` | Imagem, personagem, cenário ou capa | Catalogado; sem adaptador real |
| `freebeat-generate` | Normalização/validação de entradas de mídia | Catalogado; contrato de upload implementado no ORION |
| `freebeat-performance-video` | Performance/personagem cantando sincronizado ao áudio | Catalogado; sem adaptador real |
| `freebeat-dance-video` | Vídeo de dança sincronizado à música | Catalogado; sem adaptador real |
| `freebeat-lyric-video` | Vídeo com letra sincronizada | Catalogado; sem adaptador real |
| `freebeat-music-video` | Workflow de videoclipe | Catalogado; sem adaptador real |
| `freebeat-video-studio` | Edição e montagem de vídeo | Catalogado; sem renderer real |
| `freebeat-effect-templates` | Catálogo de efeitos e presets | Catalogado; presets locais iniciais |
| `freebeat-task-results` | Status e payload de tarefas assíncronas | Adaptado em `contracts/task-result-schema.cjs` |

## Contrato de jobs

O contrato local é versionado (`schemaVersion: 1`) e usa estados `queued`, `processing`, `completed` e `failed`. Ele valida progresso monotônico, timestamps, saídas por chave relativa de armazenamento, erros normalizados e rejeita campos de credenciais em payloads. Nenhum segredo de provedor pertence ao job.
