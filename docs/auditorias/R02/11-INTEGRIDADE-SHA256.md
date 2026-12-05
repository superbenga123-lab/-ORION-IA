# R02 — Manifesto de integridade SHA-256

**Referência:** branch `docs/audit-r02-full-project`, antes do commit deste manifesto.  
**Data:** 2026-12-05  
**Método:** SHA-256 do conteúdo UTF-8 exato retornado pela API de conteúdo do GitHub; tamanho em bytes UTF-8.  
**Escopo:** 14 arquivos finais da entrega documental (12 documentos R02, índice e status).

| Caminho | Bytes UTF-8 | SHA-256 |
|---|---:|---|
| `docs/PROJECT-STATUS.md` | 20.299 | `0ef8c666a1defe326ed61cf55abeb009c55601565a418e67768479ed59f1057b` |
| `docs/auditorias/README.md` | 9.795 | `5e4119a825c20877876541076c7c18052f7b710f3c092efb290fbe305dcf1810` |
| `docs/auditorias/R02/00-RESUMO-EXECUTIVO.md` | 9.448 | `87939ef97b850ac735ad2d522ba15e5f3c4b156c5aa8cdb6b32bd93e86100664` |
| `docs/auditorias/R02/01-ESCOPO-METODO-LIMITACOES.md` | 5.269 | `eb92a901d3e6fbc516e14e2af270d6def2c24b3aeb29e6c0ee9d546c115acc9d` |
| `docs/auditorias/R02/02-INVENTARIO-ARQUIVOS.tsv` | 120.673 | `767df41ac8ecb9f06af3c764ee7cfb1f8bd0622f1b53db18962252aa97d6fdf6` |
| `docs/auditorias/R02/02-RELATORIO-TECNICO.md` | 25.051 | `0e896d2cafb13e8a46fa460dce7f0bdc12c8eaff97dc4668292733e05b1e3f9a` |
| `docs/auditorias/R02/03-MAPA-ARQUITETURA-E-FLUXOS.md` | 7.864 | `0c80cd5439e19f3816e9514923dfa4edd2f14b3a6ac4fef843f9a81b9cddb66f` |
| `docs/auditorias/R02/04-MAPA-INTERFACE-E-FUNCIONALIDADES.md` | 5.269 | `77b94660d165e9381b6bb2a742e220578190a26e87fffc4dc25f01a2751b4acd` |
| `docs/auditorias/R02/05-DIAGNOSTICO-SERVIDOR-LOCAL.md` | 4.998 | `81be5d9db1e01d95ab1a40e97d6a0b2ba51e75f73d825fc5b326ad9b4d3901ab` |
| `docs/auditorias/R02/06-MATRIZ-PROVEDORES-E-INTEGRACOES.md` | 6.412 | `1aacb899ad6b7f7ba5f9e21c61f1ce89f8f38aef102917b0a9890764081d778a` |
| `docs/auditorias/R02/07-DIAGNOSTICO-NVIDIA-GPU-NVIDIAMIN.md` | 4.221 | `0d327a1188dd496cc4057e19e477f64887d8903749222f1357a3d020f7decfd6` |
| `docs/auditorias/R02/08-MATRIZ-SEGURANCA-E-RISCOS.md` | 7.705 | `267331facb7b2a32a73b40a7929a191fa782c869e51c2b3e1c468de07c0dc71d` |
| `docs/auditorias/R02/09-MATRIZ-TESTES-E-LIMITACOES.md` | 6.745 | `e6952f4ecf6b9a599da91eb99bc25a037bf46f3723ebd9dc952121c1981924a5` |
| `docs/auditorias/R02/10-PLANO-TECNICO.md` | 8.014 | `da5cd49bd72a5ceadeca95fe296920fb458e2d79e775cf58dd303a0e009da321` |

## Observações de integridade

- Os 14 arquivos foram lidos novamente do branch remoto e os valores foram calculados sobre o texto UTF-8 retornado.
- O inventário contém os caminhos, tamanhos e Git blob SHA dos 536 arquivos da árvore remota examinada.
- Os Git blob SHA são identificadores do Git e **não** substituem os SHA-256 desta tabela.
- Este manifesto não inclui seu próprio SHA-256 para evitar autorreferência; o blob Git e o commit do manifesto podem ser verificados pelo HEAD da PR.
- A varredura heurística dos 14 arquivos não identificou padrões típicos de segredos (chaves privadas, tokens GitHub/NVIDIA, bearer token longo, Google API key ou AWS key). Isso não substitui secret scanning no checkout local.
- Nenhum dos 14 arquivos contém placeholder de publicação.
- A integridade aqui certifica consistência textual dos documentos remotos, não funcionamento do software ou homologação dos testes.
