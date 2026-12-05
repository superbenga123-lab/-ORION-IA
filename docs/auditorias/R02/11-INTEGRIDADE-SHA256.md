# R02 — Manifesto de integridade SHA-256

**Referência:** `main@54c37228edba4da8e78ffaa5fd8b3d1953492cc1`; branch desta correção `docs/r02-final-review-findings`.  
**Método:** SHA-256 calculado sobre bytes brutos decodificados diretamente de Base64; tamanho é o comprimento real do array. Sem normalização de texto, newline ou BOM. Git blob SHA é registrado separadamente e não substitui SHA-256.  
**Escopo:** 15 documentos/índice/status. O próprio manifesto é excluído de sua tabela para evitar autorreferência.  
**Data:** 2026-12-05 UTC.

| Caminho | Bytes | SHA-256 |
|---|---:|---|
| `docs/PROJECT-STATUS.md` | 25.340 | `813bfac27903f1aa7a3414dcab6f10230cb961c2536ce96cbd5c6e2f734c76a2` |
| `docs/auditorias/README.md` | 17.363 | `91248625ae2f386833c265d32278212d43c1c427cf0028f61680830e6c3abcc1` |
| `docs/auditorias/R02/00-RESUMO-EXECUTIVO.md` | 9.448 | `f2529c6e0113b3652f3a4ac113d30c8928fa6691cc3a4512a108dfd17d17de80` |
| `docs/auditorias/R02/01-ESCOPO-METODO-LIMITACOES.md` | 5.269 | `ad6ec06c5188414e2326b06307e9c7a7edd28bb49b09b7a55207470a135cbc1c` |
| `docs/auditorias/R02/02-INVENTARIO-ARQUIVOS.tsv` | 120.673 | `50183dec58c45376561436dc9becb60035b5929c217ed3742d058078296b05d0` |
| `docs/auditorias/R02/02-RELATORIO-TECNICO.md` | 26.816 | `de71d3f369dbc6a757cb0e8a860c0895b54a329d02a5f25b8c3ec1f190109f04` |
| `docs/auditorias/R02/03-MAPA-ARQUITETURA-E-FLUXOS.md` | 7.864 | `9442bd37c374dd6c43e7f9def3062fbcbfa5323f3f408fe7b2e0b3af91c29d6e` |
| `docs/auditorias/R02/04-MAPA-INTERFACE-E-FUNCIONALIDADES.md` | 5.269 | `24fd25c87ab1df92d71ef5eb9fd42eff78855aba8ffb4825f79a0812e0cbaa4c` |
| `docs/auditorias/R02/05-DIAGNOSTICO-SERVIDOR-LOCAL.md` | 4.998 | `ac767412161cfda88dd5213bccf9bee733df818b926a07866e6c97808fadd074` |
| `docs/auditorias/R02/06-MATRIZ-PROVEDORES-E-INTEGRACOES.md` | 6.775 | `2c6237ec908e9dcb325fb4cc4bf53e70f89aabc8b3e058e6d29f46da1bf3dcc6` |
| `docs/auditorias/R02/07-DIAGNOSTICO-NVIDIA-GPU-NVIDIAMIN.md` | 4.221 | `c16715f273f8fc6c0fd13e703e4802b586db83aeaf2860fd724f391793b8c871` |
| `docs/auditorias/R02/08-MATRIZ-SEGURANCA-E-RISCOS.md` | 7.705 | `8b024ef7ae330b9f2d73cc0f97fa4fdc7ba8f05f9d825e152932c72c970a0110` |
| `docs/auditorias/R02/09-MATRIZ-TESTES-E-LIMITACOES.md` | 7.476 | `122a0d23128541e14a0c9a996656fea849d9a5311cfbfaabd2e70c148c3c6a62` |
| `docs/auditorias/R02/10-PLANO-TECNICO.md` | 8.014 | `3995c428fc91fd2b2e2259fa34965361265c0ee4e573eb5276c65f11d632c2f0` |
| `docs/auditorias/R02/12-PLANO-VALIDACAO-WINDOWS.md` | 15.900 | `d8e30498471a8fa57ae1a49834cbe8cf866698437508a657c6ef7ce000c56490` |

## Divergências em relação ao manifesto anterior

A comparação dos 14 caminhos declarados no manifesto antigo foi feita contra os bytes originais no HEAD-base da R02, `409a751c7a802d72ca2e4fd52d7fe52d036c111d`, antes das alterações documentais desta branch. **Os tamanhos coincidiram em 14/14; 13/14 SHA-256 divergiram; 1/14 coincidiu.** Abaixo, cada hash recalculado é o SHA-256 dos bytes brutos do arquivo no HEAD-base, não o hash do arquivo revisado nesta branch.

- `docs/PROJECT-STATUS.md`: antigo `0ef8c666a1defe326ed61cf55abeb009c55601565a418e67768479ed59f1057b`; recalculado no HEAD-base `7c00067a8976b5d0cc5bc37cfdb85b6ae0829c16affc95e5b0baaa2cec227bd2`; 20.299 bytes.
- `docs/auditorias/README.md`: antigo `5e4119a825c20877876541076c7c18052f7b710f3c092efb290fbe305dcf1810`; recalculado no HEAD-base `8ef6c2d77180bbe682954e38c8f0012ee1352c97d68479a83db342b439fe02e7`; 9.795 bytes.
- `docs/auditorias/R02/00-RESUMO-EXECUTIVO.md`: antigo `87939ef97b850ac735ad2d522ba15e5f3c4b156c5aa8cdb6b32bd93e86100664`; recalculado `f2529c6e0113b3652f3a4ac113d30c8928fa6691cc3a4512a108dfd17d17de80`; 9.448 bytes.
- `docs/auditorias/R02/01-ESCOPO-METODO-LIMITACOES.md`: antigo `eb92a901d3e6fbc516e14e2af270d6def2c24b3aeb29e6c0ee9d546c115acc9d`; recalculado `ad6ec06c5188414e2326b06307e9c7a7edd28bb49b09b7a55207470a135cbc1c`; 5.269 bytes.
- `docs/auditorias/R02/02-INVENTARIO-ARQUIVOS.tsv`: antigo `767df41ac8ecb9f06af3c764ee7cfb1f8bd0622f1b53db18962252aa97d6fdf6`; recalculado `50183dec58c45376561436dc9becb60035b5929c217ed3742d058078296b05d0`; 120.673 bytes.
- `docs/auditorias/R02/03-MAPA-ARQUITETURA-E-FLUXOS.md`: antigo `0c80cd5439e19f3816e9514923dfa4edd2f14b3a6ac4fef843f9a81b9cddb66f`; recalculado `9442bd37c374dd6c43e7f9def3062fbcbfa5323f3f408fe7b2e0b3af91c29d6e`; 7.864 bytes.
- `docs/auditorias/R02/04-MAPA-INTERFACE-E-FUNCIONALIDADES.md`: antigo `77b94660d165e9381b6bb2a742e220578190a26e87fffc4dc25f01a2751b4acd`; recalculado `24fd25c87ab1df92d71ef5eb9fd42eff78855aba8ffb4825f79a0812e0cbaa4c`; 5.269 bytes.
- `docs/auditorias/R02/05-DIAGNOSTICO-SERVIDOR-LOCAL.md`: antigo `81be5d9db1e01d95ab1a40e97d6a0b2ba51e75f73d825fc5b326ad9b4d3901ab`; recalculado `ac767412161cfda88dd5213bccf9bee733df818b926a07866e6c97808fadd074`; 4.998 bytes.
- `docs/auditorias/R02/06-MATRIZ-PROVEDORES-E-INTEGRACOES.md`: antigo `1aacb899ad6b7f7ba5f9e21c61f1ce89f8f38aef102917b0a9890764081d778a`; recalculado `63c7fa8357277f416bd136fba76d5ed29192eced8d584addbbacb0036bf8ef51`; 6.412 bytes.
- `docs/auditorias/R02/07-DIAGNOSTICO-NVIDIA-GPU-NVIDIAMIN.md`: antigo `0d327a1188dd496cc4057e19e477f64887d8903749222f1357a3d020f7decfd6`; recalculado `c16715f273f8fc6c0fd13e703e4802b586db83aeaf2860fd724f391793b8c871`; 4.221 bytes.
- `docs/auditorias/R02/08-MATRIZ-SEGURANCA-E-RISCOS.md`: SHA-256 antigo publicado no manifesto da PR #5 `267331facb7b2a32a73b40a7929a191fa782c869e51c2b3e1c468de07c0dc71d`; SHA-256 recalculado nos bytes da versão R02 `8b024ef7ae330b9f2d73cc0f97fa4fdc7ba8f05f9d825e152932c72c970a0110`; SHA-256 da versão final em `main@54c37228edba4da8e78ffaa5fd8b3d1953492cc1` `8b024ef7ae330b9f2d73cc0f97fa4fdc7ba8f05f9d825e152932c72c970a0110`; 7.705 bytes; Git blob SHA `428828857817e22004121644277bd81f2a87712c`.
- `docs/auditorias/R02/09-MATRIZ-TESTES-E-LIMITACOES.md`: antigo `e6952f4ecf6b9a599da91eb99bc25a037bf46f3723ebd9dc952121c1981924a5`; recalculado `62a527bc89352591235fa345ddb2da5bdba33bfcf4e15dd690592177ddb2e509`; 6.745 bytes.
- `docs/auditorias/R02/10-PLANO-TECNICO.md`: antigo `da5cd49bd72a5ceadeca95fe296920fb458e2d79e775cf58dd303a0e009da321`; recalculado `3995c428fc91fd2b2e2259fa34965361265c0ee4e573eb5276c65f11d632c2f0`; 8.014 bytes.

O único hash que coincidiu foi o de `docs/auditorias/R02/02-RELATORIO-TECNICO.md` (`0e896d2cafb13e8a46fa460dce7f0bdc12c8eaff97dc4668292733e05b1e3f9a`). O plano Windows é novo e não integra a comparação histórica dos 14 caminhos.

Os hashes da tabela principal para README e status são diferentes dos hashes históricos acima porque esses dois documentos foram editados nesta branch para reconciliar R00/R01/R02 e referências Git. Os hashes finais da tabela foram recalculados e conferidos contra os bytes já publicados no HEAD desta branch.


### Proveniência completa do apontamento SEC-08 (Codex P2)

| Identificador | Valor | Significado |
|---|---|---|
| SHA-256 antigo publicado | `267331facb7b2a32a73b40a7929a191fa782c869e51c2b3e1c468de07c0dc71d` | Linha literal do manifesto da PR #5 no HEAD da branch R02 `d966897b2578c8c6ac26a294d24dd598505a4e3a`. |
| SHA-256 recalculado no arquivo da R02 | `8b024ef7ae330b9f2d73cc0f97fa4fdc7ba8f05f9d825e152932c72c970a0110` | Hash dos bytes brutos (7.705 bytes) na primeira referência R02 que contém SEC-08. |
| SHA-256 da versão final | `8b024ef7ae330b9f2d73cc0f97fa4fdc7ba8f05f9d825e152932c72c970a0110` | Hash dos bytes de SEC-08 em `main@54c37228edba4da8e78ffaa5fd8b3d1953492cc1`; coincide com o recalculado. |
| Git blob SHA | `428828857817e22004121644277bd81f2a87712c` | Identificador do objeto Git, distinto de SHA-256. |

O arquivo SEC-08 não existia no HEAD inicial da main usado como base da auditoria R02 (`ddd247387218655ea1014d24bfcf4ef16c2324e7`). Foi introduzido no commit `b80ddd564b268eb8e005141928f76ee778775b72` e está presente no HEAD final da branch R02 `d966897b2578c8c6ac26a294d24dd598505a4e3a`. A comparação histórica do conteúdo foi feita nessa referência R02 que contém o arquivo e confrontada com a versão final da main.

**Divergência de transcrição:** a sequência `267331facb7b2a32a73cc0f97fa4fdc7ba8f05f9d825e152932c72c970a0110` (63 caracteres hexadecimais) citada na ordem recebida não é o valor que aparece no manifesto original da PR #5 e não tem o comprimento de um SHA-256. É registrada somente como transcrição incorreta; não foi utilizada como hash antigo, recalculado, final ou Git blob SHA.
## Procedimento reproduzível no checkout Windows

O procedimento recupera o blob do commit diretamente para arquivo temporário binário e calcula o hash sobre esses bytes, sem conversão de CRLF/LF ou BOM:

~~~powershell
$head = (git rev-parse HEAD).Trim()
$relativePath = 'docs/auditorias/R02/00-RESUMO-EXECUTIVO.md'
$blob = (git rev-parse "$($head):$relativePath").Trim()
$verifyDir = Join-Path $env:TEMP ("ORION-R02-HASH-" + [guid]::NewGuid().ToString('N'))
if (Test-Path -LiteralPath $verifyDir) { throw "Diretório já existe; não sobrescrever." }
New-Item -ItemType Directory -Path $verifyDir | Out-Null
$rawFile = Join-Path $verifyDir 'artifact.bin'
$rawCommand = 'git cat-file blob ' + $blob + ' > "' + $rawFile + '"'
& $env:ComSpec /d /s /c $rawCommand
if ($LASTEXITCODE -ne 0) { throw "git cat-file falhou: $LASTEXITCODE" }
$byteCount = (Get-Item -LiteralPath $rawFile).Length
$sha256 = (Get-FileHash -LiteralPath $rawFile -Algorithm SHA256).Hash.ToLowerInvariant()
[pscustomobject]@{ Commit=$head; Path=$relativePath; GitBlob=$blob; Bytes=$byteCount; SHA256=$sha256 }
~~~

Repetir para cada linha da tabela. Confirmar que `HEAD` é o commit desejado; se o objeto não existir localmente, não fazer fetch sem autorização. O diretório temporário deve ser novo, fora do checkout, sem sobrescrever/limpar arquivos. Para comparar o working tree, calcular separadamente `Get-FileHash` e `Length`; diferenças por `core.autocrlf`, atributos de texto, BOM ou conversão local devem ser registradas, não corrigidas automaticamente.

## Exceção do próprio manifesto

`docs/auditorias/R02/11-INTEGRIDADE-SHA256.md` não aparece na tabela por ser o próprio manifesto. Seu SHA-256 não é presumido nem inferido e não é substituído pelo Git blob SHA. A integridade de sua versão publicada deve ser conferida pelo conteúdo do commit/HEAD da PR.

## Limites

- Git blob SHA é identificador do objeto Git; não é SHA-256 do conteúdo e não substitui qualquer valor da tabela.
- Os hashes atestam identidade dos bytes dos documentos listados, não funcionamento do software, execução de testes, integridade do checkout Windows ou homologação operacional.
- A varredura heurística anterior de segredos não substitui secret scanning no checkout local.
