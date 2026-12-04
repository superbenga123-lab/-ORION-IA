# BOTÃO COPIAR CÓDIGO-FONTE — IMPLEMENTAÇÃO E VALIDAÇÃO

**Data:** 2026-12-01  
**Escopo:** somente o botão de copiar código na aba CÓDIGO. Nenhuma outra refatoração foi iniciada.  
**Backup prévio:** `05-APLICACAO\DOCUMENTACAO\ARQUITETURA\BACKUP_UX_COPIAR_CODIGO\20261201-131004\`.

---

## 1. Implementação

Foi adicionado um botão compacto no canto superior direito de `.pro-code-viewer-head`, alinhado ao caminho do arquivo selecionado.

- Ícone de cópia existente (`copy`), confirmação (`check`), falha (`close`) e processamento (`refresh`).
- Tooltip e `aria-label`: `Copiar código`.
- Caminho completo preservado no tooltip do título, mesmo quando truncado.
- Botão de 28 × 28 px, sem aumentar desnecessariamente a altura do cabeçalho.
- Tema escuro, hover, foco visível, estados desabilitado/processamento/sucesso/erro.
- Feedback textual: `Copiando código…`, `Código copiado!` e `Não foi possível copiar o código`.
- Restauração automática do ícone e da mensagem após `COPY_FEEDBACK_MS`.

## 2. Funcionamento real

`copySourceFile()` usa `state.codePreview.content`, que é o conteúdo integral retornado pelo backend após validação do workspace. Não usa as linhas renderizadas nem o DOM.

- Não inclui numeração visual, títulos, badges, caminhos de interface ou mensagens do chat.
- Preserva indentação, quebras de linha, Unicode e caracteres especiais.
- Arquivos com mais de 2.000 linhas são copiados integralmente, não apenas as 2.000 linhas exibidas.
- Se o conteúdo estiver truncado, em leitura, ausente ou com erro, a cópia é bloqueada.
- Cliques concorrentes não iniciam duas operações.
- Falha na cópia mostra erro e permite nova tentativa.
- A troca de arquivo/conversa/projeto invalida o estado de cópia anterior.

Não foi criado IPC: a implementação reutiliza `copyText()` e o canal existente `orion:copy-text`, que chama `clipboard.writeText` no processo principal. O limite do backend de preview (256 KiB) é menor que o limite do canal de clipboard (512 KiB).

## 3. Segurança

- O botão não lê filesystem diretamente e não recebe um caminho arbitrário.
- Só fica habilitado quando o arquivo já foi validado e lido pela `AccessPolicy`.
- Não altera arquivos, permissões, histórico ou projetos.
- `.env`, caminhos externos, conteúdo binário e possíveis segredos continuam bloqueados pelo backend.
- A visualização permanece somente leitura.

## 4. Arquivos modificados

| Arquivo | Alteração |
|---|---|
| `01-INTERFACE/src/renderer/pro-shell.js` | `copySourceFile`, `buildCodeCopyButton`, estados de cópia, tooltip e integração no cabeçalho |
| `01-INTERFACE/src/renderer/pro.css` | Posicionamento, responsividade, hover, foco e estados do botão |
| `01-INTERFACE/test/unit/ux-copy-source-file.test.cjs` | **Criado** — 12 testes específicos |
| `01-INTERFACE/test/unit/ux-interrupt-code-preview.test.cjs` | Harness do visualizador atualizado para a nova dependência `buildCodeCopyButton` |

`main.js`, `preload.js`, `ContextBroker`, `ChatService`, NIM, MCP, histórico, memória, projetos, botão Enviar, botão Interromper e instalador não foram alterados.

## 5. Testes automatizados

| Resultado | Testes | Aprovados | Falhas | Ignorados |
|---|---:|---:|---:|---:|
| Baseline | 713 | 712 | 0 | 1 |
| **Suíte final** | **725** | **724** | **0** | **1** |

Os 12 testes novos cobrem Python, JavaScript, CSS, arquivo longo, indentação/Unicode, ausência de numeração, alternância de arquivos, ausência de seleção, acesso negado, conteúdo truncado, falha/repetição, clique concorrente e posicionamento/estados do botão.

## 6. Validação manual no Electron

| Verificação | Resultado |
|---|---|
| Python: `00_CORE/architecture/valente_model.py` | Botão clicado; `Código copiado!`; 171 linhas; conteúdo da preview idêntico ao arquivo |
| Clipboard do Python | **Hash idêntico ao arquivo após normalização do BOM**, 4.488 bytes; indentação e LF preservados |
| JSON longo: `feed.json` | Botão clicado; `Código copiado!`; 194.010 bytes copiados integralmente |
| Clipboard do JSON | **Hash idêntico ao arquivo**, 194.010 bytes |
| Sem arquivo selecionado | Botão desabilitado; nenhuma cópia |
| Arquivo com acesso negado/truncado | Cópia bloqueada; nenhum sucesso falso |
| Responsividade | Em viewport 900 × 700, botão de 28 × 28 permaneceu dentro do cabeçalho e sem sobrepor o título |
| Interface/chat | Nenhum texto do chat entrou na cópia |

Hashes registrados:

- Python: `4301fbf9…b6957` (clipboard = arquivo, após remover somente o BOM das duas extremidades).
- JSON: `08e94f7b…ef0a4` (clipboard = arquivo).

Capturas inspecionadas:

- `01-copiar-python.png`
- `02-copiar-json-longo.png`

Elas mostram o botão no canto superior direito, ícone de confirmação e a mensagem `Código copiado!`.

### Tipos não disponíveis nos projetos reais

O índice autorizado dos projetos disponíveis contém Python e JSON, mas não arquivos JavaScript ou CSS fora de diretórios ignorados. Por isso, JavaScript e CSS foram validados por testes automatizados; nenhum arquivo fictício foi criado para a validação manual.

### Outros eventos

As tentativas de ativar a raiz pela mensagem apresentaram `ECONNRESET` no NVIDIA NIM. A ativação ocorre antes da inferência e não impediu a validação da cópia. Nenhuma credencial foi alterada.

## 7. Evidências

`C:\Users\eric\AppData\Local\Temp\opencode\orion-copy-homologacao\`

- `copy-python.json` / `copy-python.log`
- `copy-json-long.json` / `copy-json-long.log`
- `01-copiar-python.png`
- `02-copiar-json-longo.png`
- `check-responsive.cjs` — medidas de cabeçalho/título/botão em viewport estreita
- `electron-stderr.log`

Suíte final: `C:\Users\eric\AppData\Local\Temp\opencode\orion-copy-after-full.txt`.

## 8. Critério final

O botão está disponível no cabeçalho de qualquer arquivo aberto na aba CÓDIGO, copia o conteúdo integral e formatado para o clipboard real do Windows, apresenta feedback adequado e não altera arquivos ou permissões. O projeto original VALENTE foi restaurado como ativo ao final.
