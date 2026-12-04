# REFINAMENTO UX — BOTÃO INTERROMPER E ABA CÓDIGO

**Data:** 2026-12-01  
**Escopo:** somente as duas correções solicitadas. Nenhuma etapa de deliberação/multiagente ou refatoração adicional foi iniciada.  
**Backup prévio:** `05-APLICACAO\DOCUMENTACAO\ARQUITETURA\BACKUP_UX_INTERROMPER_CODIGO\20261201-102520\`.

---

## 1. Resultado final

- O botão Interromper agora ocupa **exatamente o mesmo espaço, tamanho e posição** do botão Enviar, com ícone quadrado e tooltip `Interromper geração`.
- O cancelamento usa o `requestId` real, aguarda a confirmação do backend, trata término natural e bloqueia cliques repetidos.
- Deltas permanecem associados à conversa que originou a requisição, mesmo quando outra conversa é selecionada.
- A aba CÓDIGO exibe somente arquivos reais do workspace, com lista, caminho relativo, linguagem, linhas e destaque de sintaxe, em modo somente leitura.
- Nenhum texto de conversa, prompt, resposta ou streaming é usado como fonte da aba CÓDIGO.
- A aba INTERFACE renderiza HTML real sanitizado; o problema de conteúdo vazio causado por `<template>` foi corrigido.

## 2. Arquivos alterados

| Arquivo | Alteração |
|---|---|
| `01-INTERFACE/src/renderer/pro-shell.js` | Estado/cancelamento, isolamento de deltas, preview Código/Interface, visualizador somente leitura |
| `01-INTERFACE/src/renderer/pro.css` | Mesmo slot/estilo dos botões e layout profissional da visualização de código |
| `01-INTERFACE/main.js` | Extensão compatível do `orion:project-source` para preview por projeto/workspace |
| `01-INTERFACE/test/unit/etapa2-preview.test.cjs` | Expectativas atualizadas para a separação obrigatória Código × Interface |
| `01-INTERFACE/test/unit/ipc-security.test.cjs` | Testes de preview, arquivos reais, fora do workspace, segredos e normalização do harness VM |
| `01-INTERFACE/test/unit/ux-interrupt-code-preview.test.cjs` | **Criado** — 14 testes de botão, cancelamento, DOM, contrato e CSS |

Não foram alterados: `preload.js`, `package.json`, `chat-service.cjs`, `context-broker.cjs`, `composition.cjs`, NIM, MCP, agentes, histórico, memória, projetos, instalador ou identidade visual. A contagem de `ipcMain.handle(` permaneceu **100 antes e 100 depois**.

## 3. Botão Interromper — comportamento real

### Visual

- Enviar: seta para cima, círculo turquesa oficial.
- Interromper: quadrado de parada, círculo discreto de **34 × 34 px**, sem texto comprido.
- Os dois botões ficam no mesmo slot, após o seletor de agente.
- Tooltip e `aria-label`: `Interromper geração`.

### Estado e corrida

- `requestConversationId` identifica a conversa da requisição.
- `cancellingRequestId` impede cliques repetidos enquanto a confirmação está pendente.
- `cancelledRequestId` só é definido quando `orion:chat-cancel` retorna `true`.
- Retorno `false` significa que o backend já removeu o controller: a resposta terminou naturalmente e não é reclassificada como cancelada.
- Se a requisição terminar durante o clique, nenhum estado novo é marcado como cancelado.
- O botão Enviar só retorna quando o `sendMessage` encerra e reabilita input/anexos.
- Deltas de uma requisição não são desenhados em outra conversa selecionada.

## 4. Aba CÓDIGO — contrato e segurança

O canal `orion:project-source` foi mantido. O modo legado por string continua usando a mesma allowlist da interface. O novo modo recebe:

```js
{
  projectId,
  conversationId,
  fileName // opcional, somente caminho relativo da lista autorizada
}
```

### Listagem

- Vem de `CodeIntelligence.getIndex(root)`, portanto contém somente arquivos reais encontrados.
- Filtra linguagens desconhecidas, `.env`, nomes sensíveis, traversal e caminhos fora da raiz.
- Limita a lista a 200 arquivos, priorizando `modified`, `consulted` e depois disponíveis.

### Leitura

- Exige correspondência entre `projectId`, a conversa e a raiz ativa de `WorkspaceSession`.
- Usa `AccessPolicy.inspectWriteTarget` para validação física do arquivo dentro da raiz.
- Abre com `O_RDONLY | O_NOFOLLOW | O_CLOEXEC`, limita a 256 KiB e confirma identidade/tamanho/mtime antes e depois.
- Recusa conteúdo binário, alteração concorrente e indícios de credenciais/chaves privadas.
- Não há caminho absoluto arbitrário vindo do renderer nem API genérica de filesystem.

A primeira versão usava `ToolBroker`, mas o fluxo real mostrou que ele também exige concessão específica do `FolderAccessManager`. Para não ampliar permissões nem contornar esse bloqueio, a leitura final foi confinada pela `AccessPolicy` e pela raiz ativa da conversa. O `ToolBroker` continua sendo a origem dos registros reais de execução do agente.

### Consultado e modificado

- `modified`: execução real bem-sucedida de `filesystem_create_file`, `filesystem_edit_file` ou `filesystem_patch_file` na conversa.
- `consulted`: execução real de leitura do agente ou leitura real do arquivo pela própria preview.
- Registros de leitura da preview ficam apenas em memória, com limite de 500 entradas e sem nova persistência.
- Diff não é inventado: quando não disponível, a interface informa que está mostrando o conteúdo atual.

### Proibição de conversa

`state.codePreview` é independente de `state.preview`. A aba CÓDIGO não lê `assistant.content`, `chat.messages`, prompts ou histórico. Streaming só pode atualizar a aba INTERFACE quando ela está ativa e na conversa de origem.

## 5. Aba INTERFACE

Foi preservada a renderização sanitizada existente. O arquivo real `index.html` está dentro de `<template>`, e o sanitizador descartava todo o conteúdo. Agora:

- `<template>` é tratado como contêiner transparente usando `template.content`.
- Scripts, estilos inline, iframes, SVG e demais elementos inseguros continuam removidos.
- O HTML real é apresentado sem ser executado.
- A aba CÓDIGO permanece separada e continua mostrando a fonte ao retornar.

## 6. Testes automatizados

| Resultado | Testes | Aprovados | Falhas | Ignorados |
|---|---:|---:|---:|---:|
| Baseline antes da edição | 696 | 695 | 0 | 1 |
| **Suíte final** | **713** | **712** | **0** | **1** |

Foram acrescentados 17 testes: 14 de UX/renderer e 3 de IPC. Os testes antigos de preview foram atualizados somente nos pontos incompatíveis com a nova regra obrigatória de não mostrar conversas na aba CÓDIGO.

Cobertura inclui: envio normal, aparecimento do botão, cancelamento real, restauração, reenvio, outra conversa selecionada, término natural, clique repetido, lista de fontes, consultado, modificado, ausência de conversa, troca de abas/projetos, arquivo fora do workspace e segredos.

## 7. Validação real no Electron

| Fluxo | Evidência real |
|---|---|
| Envio normal | Botão circular turquesa de 34 px; Interromper oculto |
| Interromper durante streaming | Mesma posição/geometria do Enviar; tooltip correto; captura `06-interromper-streaming.png` |
| Cancelamento com outra conversa selecionada | `requestId` original cancelado; nenhum delta de A exibido em B |
| Clique repetido | Bloqueado; nenhum segundo cancelamento |
| Retorno ao Enviar | Input reabilitado, Interromper oculto |
| Nova mensagem após cancelar | Novo `requestId`, resposta natural com streaming |
| Lista Código | 52 arquivos reais no índice autorizado de VALENTE |
| Arquivo real | `00_CORE/architecture/valente_model.py`, Python, 171 linhas, destaque sintático e somente leitura |
| Consultado | Badge `CONSULTADO` após atualização |
| Interface | HTML real renderizado, 4 grupos visuais e conteúdo não vazio; captura `05-interface-inspecao.png` |
| Troca de projetos | Nenhum arquivo de VALENTE reutilizado em origem-entrega; VALENTE restaurado |
| Fora do workspace | `../fora.js` e `.env` retornaram `FILE_NOT_ALLOWED` |

As capturas foram inspecionadas visualmente. A aba Código apresenta lista, caminho relativo, linhas numeradas e sintaxe; o botão Interromper aparece circular e alinhado ao Enviar.

### Não executado por segurança

Nenhum arquivo do usuário foi criado, editado ou removido para testar `MODIFICADO`. Esse estado foi validado por metadados reais de execução no teste de IPC, sem realizar escrita em projetos reais.

## 8. Problemas encontrados e tratamento

1. **Roteiro inicial selecionava conversa errada:** corrigido para selecionar explicitamente o chat antes da preview.
2. **Bridge não gravável:** o CDP não conseguiu instrumentar `window.orion`; o roteiro passou a usar `__ORION_PRO_TEST__.getRequestState()` em vez de alterar a bridge.
3. **`SCOPE_REQUIRED` no ToolBroker:** a conversa não tinha concessão do `FolderAccessManager`. A leitura foi revista para `AccessPolicy` + raiz ativa, sem ampliar permissões.
4. **Seletor nativo de pasta:** tentativas de autorização terminaram canceladas/timeout. Nenhuma autorização foi forçada.
5. **Interface vazia:** `template` e `template.content` eram descartados; corrigido e verificado visualmente.
6. **NVIDIA NIM:** duas tentativas posteriores de ativar a raiz pela mensagem falharam com `ECONNRESET`. Esse erro foi registrado, não ocultado. O workspace já estava ativo e os testes dos componentes continuaram válidos. Envios anteriores e o reenvio após cancelamento foram bem-sucedidos.

## 9. Evidências

Diretório temporário:

`C:\Users\eric\AppData\Local\Temp\opencode\orion-ux-homologacao\`

- `relatorio-cancelamento-final.json` — 2 etapas de cancelamento aprovadas.
- `relatorio-codigo-final.json` — 6 etapas aprovadas de preview; ativação NIM com falha registrada separadamente.
- `relatorio-natural-retry.json` — falha pública `ECONNRESET`.
- `01-envio-normal.png`, `02-codigo-lista.png`, `03-codigo-arquivo.png`, `04-codigo-consultado.png`, `05-interface-inspecao.png`, `06-interromper-streaming.png`, `07-envio-apos-cancelar.png`.
- `electron-final-stderr.log` e hashes antes/depois de provedor, projetos e preload.

Suíte final: `C:\Users\eric\AppData\Local\Temp\opencode\orion-ux-final-full.txt`.

## 10. Critério final

Os dois componentes foram corrigidos em comportamento e apresentação. O cancelamento foi exercitado de verdade no backend, a aba CÓDIGO exibiu código-fonte real autorizado e a aba INTERFACE apresentou conteúdo visual real sanitizado. Nenhuma conversa é usada como conteúdo da aba CÓDIGO.
