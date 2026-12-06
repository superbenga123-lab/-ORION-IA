# REA — Hydra Visual Synth: mapa de protocolo e integração

**Inspeção da referência:** 2026-12-06  
**Repositório de referência:** [brandon-stargrave/hydra-mcp](https://github.com/brandon-stargrave/hydra-mcp)  
**HEAD inspecionado:** `14ac47d01ae2ca9914e792ab365c67e9cfbb7df8`  
**Alvo:** [Hydra Visual Synth](https://hydra.ojack.xyz/). A identificação decorre do contexto audiovisual do ORION; não prova que esse é o runtime local pretendido.

> Esta é engenharia reversa estática de código público. Nenhuma instância real, navegador ou dispositivo foi conectado.

## 1. Arquitetura observada

```text
MCP client (stdio)
  -> server/hydra_mcp.py (proxy de ferramentas)
  -> HTTP REST em 127.0.0.1:8140
  -> deck/hydra_deck.py (daemon e estado da composição)
  -> WebSocket /ws
  -> bridge no browser / hydra-synth / WebGL
  -> canvas frames -> WebSocket binário -> out/hydra_out.py -> NDI ou Syphon
```

O servidor MCP é um proxy fino; o daemon Deck mantém documento, sessões de browser e eleição de aba primária. A aba primária executa a composição; abas mirror acompanham alterações. A página própria e o adaptador para `hydra.ojack.xyz` usam o bridge browser-side.

## 2. REST observado

Base padrão: `http://127.0.0.1:8140`.

| Método | Rota | Contrato/efeito |
|---|---|---|
| GET | `/deck/state` | Abas, primary, blocos/autores, erros e fontes |
| GET | `/deck/document` | Blocos, texto consolidado e texto do editor externo quando disponível |
| GET | `/deck/reference` | Transformações do engine ativo, filtradas por nome/tipo |
| GET | `/deck/sketches` | Biblioteca local de composições |
| POST | `/deck/block` | Escreve/substitui bloco; dry-run por padrão |
| POST | `/deck/crossfade` | Transição visual com outputs temporários; duração 0,5–30 s |
| POST | `/deck/drop` | Remove bloco e limpa/restaura outputs afetados |
| POST | `/deck/sketch` | Substitui composição inteira, após validar blocos |
| POST | `/deck/define` | Define função GLSL customizada |
| POST | `/deck/source` | Seleciona image/video/camera/screen/clear para s0–s3 |
| POST | `/deck/audio` | Ativa/tuna FFT do microfone e consulta `a.fft` |
| POST | `/deck/look` | Captura screenshot PNG do canvas |
| POST | `/deck/render` | Seleciona output o0–o3/all |
| POST | `/deck/transport` | Ajusta speed, BPM e resolução |
| POST | `/deck/hush` | Limpa composição; arquiva documento primeiro |
| POST | `/deck/save` | Persiste sketch e thumbnail local |
| POST | `/deck/load` | Carrega sketch salvo, potencialmente substituindo conteúdo |
| POST | `/deck/video` | Controla status/start/stop da saída de frames |

`hydra_share_url` é montada no proxy MCP usando o documento, não é uma rota REST própria.

## 3. WebSocket browser ↔ Deck

Endpoint: `ws://127.0.0.1:8140/ws`.

| Direção | Mensagem | Campos/uso |
|---|---|---|
| Browser → Deck | `hello` | version, href, status, transforms |
| Browser → Deck | `status` | Estado periódico: visible, FPS, size, speed/BPM, áudio, sources, editor/errors |
| Browser → Deck | `reply` | id e resultado de operação |
| Browser → Deck | `edit` | Edições/blocos no editor humano |
| Deck → Browser | `role` | Papel `primary` ou `mirror` |
| Deck → Browser | `doc` | Blocos, autor, source e replay |
| Deck → Browser | `req` | id, op e argumentos; `id=null` usado em broadcasts |

Operações bridge identificadas: block, crossfade, sketch, define, drop, run, source, audio, look, reference, render, transport, frames e hush. As operações são enfileiradas na aba para serializar acesso à avaliação, captura de erros e shader taps. O bridge reconecta com backoff e emite status aproximadamente a cada segundo.

## 4. Guardrails e riscos

- Deck faz bind em loopback. O middleware valida Host contra `127.0.0.1:<port>` ou `localhost:<port>`.
- Rotas `/deck/*` recusam qualquer cabeçalho `Origin`; quando configurado, exigem `X-Hydra-Token`.
- WebSocket aplica allowlist de origins; a extensão de browser tem allowlist de IDs.
- Blocos com autoria `human` são protegidos por padrão. `take=true` permite apropriação e deve permanecer falso em qualquer integração ORION sem pedido explícito.
- `drop`, `sketch`, `hush`, `load` e overwrite alteram ou destroem estado. Exigir consentimento específico, snapshot e confirmação.
- `hydra_block` executa JavaScript no contexto do navegador. A validação tenta rodar em Hydra auxiliar e compilar shaders, mas não constitui sandbox universal. `loadScript()` pula o dry-run documentado.
- Camera, screen capture e microphone exigem permissões/ação humana. Não solicitar automaticamente.
- URLs de imagem/vídeo dependem de CORS; não confiar em URL arbitrária.
- Screenshot é dado visual potencialmente sensível.
- Browser bridge e `hydra-synth` são declarados AGPL-3.0-or-later; Python de referência MIT; NDI runtime sob EULA própria. Não copiar bundles AGPL para ORION sem revisão jurídica/licenciamento.

## 5. Áudio e Media Core

A referência `hydra_audio(enable=true)` recarrega a página com captura de **microfone** e disponibiliza FFT em `a.fft`. Não foi encontrado contrato de ingestão direta de MP3/WAV. Para sincronizar visuais à faixa gerenciada pelo ORION, projetar uma ponte própria usando o asset autorizado e um AudioContext/AnalyserNode no renderer ou protocolo local de amostras. Definir sample rate, FFT size, bins, smoothing, latência, seek/pause, volume e clock sincronizado com timeline. Não usar microfone virtual/driver como atalho.

## 6. Saída de vídeo

A bridge browser usa `canvas.captureStream(fps)`, `MediaStreamTrackProcessor` e `VideoFrame.copyTo(..., {format:'RGBA'})`; envia frames binários por WebSocket, com um frame em voo e descarte/backpressure até ACK. `out/hydra_out.py` encaminha a NDI (Windows/macOS/Linux) ou Syphon (macOS). Requer Chromium e runtime/out server compatível. Não é equivalente a exportar MP4 nem a gerar vídeo cinematográfico completo.

## 7. Compatibilidade com ORION

- `mcp-host.cjs` atual inicia um filesystem MCP com flags e raízes confinadas. O servidor Hydra descrito não aceita esse contrato de inicialização.
- `mcp-gateway.cjs` possui allowlist fechada de filesystem read-only e operações nativas limitadas. Não ampliar a allowlist genérica para executar ferramentas Hydra.
- A integração deve ter host/client/policy próprios em Main, com capabilities separadas: read-only; visual-write; external sources; capture; video-out; destructive.
- Renderer não recebe acesso livre a HTTP/WS nem a avaliação de código. Main valida payloads e capacidades, confere sender/frame e aplica limites.
- Primeira entrega de produção deve ser read-only e sem screenshot automático; depois habilitar writes não destrutivos com aprovação, mantendo operações destrutivas bloqueadas.

## 8. Emuladores desta etapa

`tools/rea/devices/hydra_deck_emulator.py` reproduz subset REST em loopback e memória volátil. Não abre URLs, não solicita permissões, não executa JS/GLSL, não renderiza, não gera screenshots e não envia frames NDI/Syphon. `/deck/look` e `/deck/video` falham fechados com HTTP 503. Todos os resultados operacionais declaram `simulated` e `execution=not_performed`.

`tools/rea/devices/hydra_ws_emulator.py` implementa handshake RFC 6455 em `/ws`, validando Host, Origin e frames mascarados de cliente. Implementa mensagens `hello`, `status`, `edit`, `reply`, ping/pong, `role`, `doc` e `req`; faz eleição de `primary/mirror`, promoção após desconexão, broadcast de alterações humanas e heartbeat controlado. Aceita somente frames de texto JSON para mensagens da aplicação. O servidor é uma fixture de protocolo e não se conecta ao browser Hydra nem executa operações visuais.

Testes atuais: 22 REST + 18 WebSocket = 40 testes. Os emuladores usam processos/portas separados (8140 e 8141).

## 9. Plano incremental

1. H01–H04: mapeamento público, emuladores REST e WebSocket, papéis, eventos e testes de contrato.
2. H05–H06: client tipado e host/policy isolados, primeiro read-only, depois writes mínimos.
3. H07: ponte de áudio gerenciado MP3/WAV para analyser, sem mic virtual.
4. H08–H09: testes com Hydra WebGL real, browser, permissões e NDI, em runtime autorizado.
5. H10: integração Media Core/UI/E2E e revisão independente.

## Referências

- [hydra-mcp README](https://github.com/brandon-stargrave/hydra-mcp/blob/main/README.md)
- [Deck REST/WS](https://github.com/brandon-stargrave/hydra-mcp/blob/main/deck/hydra_deck.py)
- [MCP proxy](https://github.com/brandon-stargrave/hydra-mcp/blob/main/server/hydra_mcp.py)
- [Browser bridge](https://github.com/brandon-stargrave/hydra-mcp/blob/main/deck/page/bridge-core.js)
- [OJACK adapter](https://github.com/brandon-stargrave/hydra-mcp/blob/main/deck/page/adapters/ojack.js)
- [Frame transport](https://github.com/brandon-stargrave/hydra-mcp/blob/main/deck/page/frames.js)
- [Third-party licences](https://github.com/brandon-stargrave/hydra-mcp/blob/main/THIRD_PARTY_LICENSES.md)
