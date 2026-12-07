# Estúdio de produção — interface operacional

**Data:** 2026-12-07
**Branch:** `feature/media-studio-ui` (base: `feature/media-production-pipeline` @ `3183f05`)
**Escopo:** janela de estúdio no Electron + harness web de prévia, sobre o pipeline local já publicado.
**Natureza:** interface real ligada aos canais `orion:media:*`. Nenhum dado é simulado: cada botão executa análise, planejamento, anexo de cenas ou render no Media Core.

---

## 1. O que está pronto para usar

| Área | Entrega |
| --- | --- |
| Janela própria | `studio.html` em `BrowserWindow` separada (1480×960), mesmo `preload`, `contextIsolation`, `sandbox`, navegação e abertura de janela bloqueadas |
| Entrada | Botão **Estúdio de produção** na sidebar do ORION PRO (canal `orion:studio:open`) |
| Abas | Visão geral, Música, Storyboard, Lip-sync, Timeline, Render, Motores |
| Ações | Criar projeto, importar música (diálogo nativo), analisar, planejar direção, gerar lip-sync, montar timeline, copiar SRT, anexar pasta de cenas, renderizar, abrir arquivo |
| Estado | Trilha de 7 etapas com etapa atual, cartões de ação, avisos agregados, painel lateral de produção, rodapé com atividade e progresso |
| Eventos | Job de render acompanhado por SSE (harness) ou `orion:media:event` (Electron), com polling de segurança |
| Segurança | CSP `default-src 'self'; connect-src 'self'`; DOM construído por `createElement`/`textContent`; nenhum caminho absoluto chega ao renderer; estilos dinâmicos via CSSOM |

### 1.1 Abrir no Electron

1. Inicie o app normalmente (`pnpm dev:desktop` ou pacote instalado).
2. Na sidebar, clique em **Estúdio de produção**.
3. Crie um projeto, importe a música e siga a trilha de etapas.

A janela do estúdio usa o mesmo preload; os diálogos de arquivo/pasta e a revelação do MP4 acontecem no processo main (`orion:media:assets:import-dialog`, `orion:media:scenes:attach-dialog`, `orion:media:render:open-output`).

### 1.2 Abrir a prévia web (sem Electron)

O harness sobe o **mesmo** Media Core, o mesmo pipeline e as mesmas telas em HTTP local com token:

```bash
# demo completa: música sintética, análise, storyboard, timeline e 3 cenas reais
node scripts/studio-preview.cjs --demo

# reutilizar um diretório de dados e apenas servir a interface
node scripts/studio-preview.cjs --port=4310 --data-root=/tmp/orion-studio
```

O terminal imprime a URL com token. O arquivo `<data-root>/studio-preview.json` registra origem, token, projeto e resultado do seed. O harness escuta em `127.0.0.1` por padrão; use `--host=0.0.0.0` apenas para uma prévia de navegador na mesma máquina virtual.

Rotas:

- `GET /` e `/studio.html` — interface real com a ponte injetada.
- `POST /api/dispatch` — proxy autenticado para qualquer canal do Media Core.
- `POST /api/upload/audio` e `/api/upload/scenes` — upload dos diálogos simulados no navegador (JSON + base64, limite de 64 MB por arquivo).
- `GET /api/events` — SSE com os eventos de job persistidos.
- `GET /api/render-file?projectId=…&token=…` — MP4 do render com suporte a `Range`.

---

## 2. Contrato de mídia por cena

O render não inventa imagem: cada cena do storyboard precisa de um arquivo.

- A pasta deve conter **um clipe ou imagem por cena**, na ordem do storyboard.
- Arquivos aceitos: `mp4`, `mov`, `webm`, `mkv`, `m4v`, `png`, `jpg`, `jpeg`, `webp`.
- A ordenação é natural (`cena-2` antes de `cena-10`).
- Arquivos além do número de cenas são ignorados com aviso; arquivos a menos recusam o anexo (`SCENE_COUNT_MISMATCH`).
- Cada arquivo é importado com hash e magic bytes; a cena recebe um `assetId` e o mapa fica em `scene-media.json`.
- O render usa o mapa automaticamente; `sceneSources` explícito continua aceito pelo pipeline.

---

## 3. Fluxo de telas

| Tela | Conteúdo | Ações reais |
| --- | --- | --- |
| Visão geral | Nome, duração, BPM, cenas, timeline, 7 etapas, avisos | Criar projeto, importar, analisar, abrir etapa atual |
| Música | Duração, BPM/confiança, batidas, seções, decodificador, arquivo, barra de estrutura, curva de energia, atividade vocal | Analisar/reanalisar, importar outra faixa |
| Storyboard | Capa e contagem, busca, filtros de seção/plano, cartões com letra, plano e lip-sync, detalhe com prompt/negativo | Planejar/revisar direção, copiar prompt, filtrar, paginar |
| Lip-sync | Palavras, personagens, cues, janelas de voz, pistas labiais por personagem | Gerar/regerar plano |
| Timeline | Duração, quadros, fps, clipes, legendas, desvio máximo, régua, clipes coloridos por seção | Montar timeline, copiar SRT, abrir cena |
| Render | Preset, cenas com mídia, pasta, progresso do job, resultado, QA detalhado | Anexar pasta, renderizar, abrir arquivo |
| Motores | Status honesto de FFmpeg, análise e provedores externos + preço de referência | Nenhuma ação de rede ou compra |

### 3.1 Estados e falhas

- Sem projeto: convite para criar, sem botões decorativos.
- Sem música: importação bloqueada até existir projeto; análise bloqueada até existir faixa.
- Sem análise: direção bloqueada com mensagem clara.
- Sem timeline: anexo de cenas e render bloqueados com motivo no `title`.
- Render em andamento: botão vira “Renderizando…”, barra de progresso e atividade acompanham o job.
- Falha de render: toast + rodapé persistentes com o código real (por exemplo `SCENE_MEDIA_TOO_SHORT`).
- Avisos de análise, storyboard, pasta e QA são agregados na visão geral e no painel lateral.

---

## 4. Camadas e arquivos

| Camada | Arquivo | Papel |
| --- | --- | --- |
| Janela | `01-INTERFACE/studio.html`, `studio.css` | Marcação acessível (tablist, diálogos nativos, `aria-live`), tema claro/escuro, layout responsivo |
| Modelo | `01-INTERFACE/src/renderer/studio-model.js` | Funções puras (etapas, formatos, filtros, paginação, validação, resumo de QA), testadas sem DOM |
| Controlador | `01-INTERFACE/src/renderer/media-studio.js` | Ponte Electron/harness, carregamento paralelo, renderização segura do DOM, ações, polling e SSE |
| Main | `01-INTERFACE/main.js` | Janela do estúdio, verificação de frame confiável para os dois HTMLs, diálogos, abertura do MP4, broadcast de eventos |
| Preload | `01-INTERFACE/preload.js` | Métodos explícitos do estúdio e assinatura de eventos |
| Serviço de cenas | `05-APLICACAO/services/media/scene-media-service.cjs` | Pasta → assets → mapa `sceneId`, reanexação e resolução de caminhos |
| Orquestração | `production-service.cjs` | Resolve cenas anexadas no render e expõe `sceneMedia.*` |
| Wiring | `composition.cjs` | Injeta o serviço de cenas no pipeline |
| Harness | `scripts/studio-preview.cjs` | API HTTP autenticada, SSE, uploads, seed de demo e MP4 com `Range` |

### 4.1 Segurança aplicada

- `assertTrustedMediaIpc` aceita somente frame principal de `index.html` ou `studio.html`.
- Janela do estúdio nega `window.open`, navegação e navegação de subframe.
- O main resolve o caminho do render dentro da raiz de mídia e recusa traversal/arquivo inexistente.
- O harness exige token em toda rota `/api`; uploads têm limite de tamanho, nome saneado e extensão validada.
- A interface não usa `innerHTML` com dados de projeto/letra; o único `innerHTML` fixo é o rodapé de aviso de lip-sync.

---

## 5. Verificação executada

Ambiente Linux da nuvem, FFmpeg 7.0.2 static.

- `node --check` em todos os arquivos alterados: OK.
- `node --test "05-APLICACAO/tests/*.test.cjs"` → **65/65 aprovados, 0 falhas** (21 preexistentes + 13 Fase 0 + 15 pipeline + 4 cenas + 12 modelo da UI).
- Teste de cena: pasta natural, mapa por `sceneId`, reanexação com arquivos extras, recusa por contagem insuficiente.
- Teste de render com cenas anexadas: 8 s de áudio, render REAL `preview-720p`, duração dentro de 0,6 s da música, arquivo presente e QA aprovado.
- Harness real: projeto demo de 24 s, 3 cenas, render pela interface em 1280×720, 720 quadros, áudio AAC 48 kHz, QA aprovado (`duracao 24 s vs 24 s`).
- Navegador: 7 abas abertas e conferidas por captura; timeline montada pelo botão; render disparado pelo botão e concluído; CSP sem violações da interface (apenas o beacon do domínio de prévia é bloqueado, por design).

### 5.1 Evidências

- `artifacts/studio-overview.png`, `studio-music.png`, `studio-storyboard.png`, `studio-lipsync.png`, `studio-timeline.png`, `studio-render-ready.png`, `studio-render-done.png`, `studio-engines.png`.
- Demo anterior: `artifacts/media-demo/orion-demo.mp4` e `demo-evidence.json`.

### 5.2 Não executado

- A janela Electron não foi aberta nesta máquina (sem display/Windows/GPU). A interface foi exercitada no harness web, que usa o mesmo HTML/CSS/JS e o mesmo Media Core; a abertura da janela e o comportamento dos diálogos nativos ainda precisam de um teste manual no desktop.
- Nenhum provedor de IA foi chamado. Geração musical, geração de cenas e alinhamento forçado continuam fora do escopo desta entrega; o lip-sync é estimado (`alignmentSource: 'estimated'`).
- Sem medição de acessibilidade por ferramenta externa; a marcação usa `role=tablist`, foco por teclado nas abas, `aria-live` e rótulos, mas não houve auditoria automatizada.

---

## 6. Solução de problemas

| Sintoma | Causa provável | Correção |
| --- | --- | --- |
| “FFmpeg ausente” no topo | binário não encontrado | instale FFmpeg/FFprobe ou defina `ORION_FFMPEG_PATH`/`ORION_FFPROBE_PATH` |
| Render recusa `MISSING_SCENE_MEDIA` | pasta não anexada ou vazia | anexe uma pasta com um arquivo por cena |
| Render recusa `SCENE_MEDIA_TOO_SHORT` | clipe mais curto que a cena | use clipe com duração ≥ cena ou imagem (a imagem é estendida) |
| `SCENE_COUNT_MISMATCH` | menos arquivos que cenas | complete a pasta; extras são ignorados com aviso |
| “Ponte indisponível” | HTML aberto fora do Electron/harness | abra pela janela do estúdio ou por `scripts/studio-preview.cjs` |
| Harness responde 401 | token ausente/expirado | use a URL impressa ou o token de `studio-preview.json` |
