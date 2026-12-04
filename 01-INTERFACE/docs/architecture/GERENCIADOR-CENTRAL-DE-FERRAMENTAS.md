# ORION IA - Gerenciador Central de Ferramentas

## Objetivo

Centralizar o catalogo e a execucao controlada das ferramentas da ORION.

## Componentes

- `src/main/services/tool-manager/index.cjs`: servico central.
- `config/tools/registry.json`: catalogo de executaveis e hashes SHA256.
- `config/security/workspaces.json`: cadastro de pastas e permissoes.
- `test/unit/tool-manager.test.cjs`: testes das regras de seguranca.
- `test/unit/tool-manager-smoke.cjs`: teste real dos executaveis.
- `13-LOGS/TOOL-MANAGER`: auditoria de execucoes.

## Seguranca

- Sem shell.
- Sem argumentos livres fornecidos pelo modelo.
- Acoes iniciais limitadas a verificacao de versao.
- Executaveis permitidos somente nas pastas de ferramentas da ORION.
- Integridade validada por SHA256.
- Limite de tempo e de saida.
- Pastas de projeto autorizadas individualmente.
- Projeto ORION Desktop cadastrado somente para leitura.

## Limites desta primeira versao

O gerenciador ainda nao esta conectado ao IPC do Electron.
O main.js, preload.js e renderer.js nao foram alterados.

A integracao sera feita depois de analisar os contratos e a implementacao atual desses arquivos.

## Proxima fase

1. Revisar o catalogo e os resultados dos testes.
2. Integrar o gerenciador ao processo principal Electron.
3. Expor somente operacoes permitidas atraves do preload.
4. Construir a interface de autorizacao de pastas.
5. Adicionar acoes reais de processamento por ferramenta.