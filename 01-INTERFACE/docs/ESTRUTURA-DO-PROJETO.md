# ORION IA — estrutura atual

## Raiz única

`D:\ORION IA` é a raiz física única do ecossistema. Os módulos principais ficam diretamente nela, como irmãos, com numeração sequencial de `01` a `15` e sem prefixos repetidos.

```text
ORION IA/
├── 01-INTERFACE/                   Aplicação Electron (fontes, configs e testes)
├── 02-MODELOS/                     Pesos GGUF compartilhados
├── 03-MOTOR-IA/                    llama.cpp, Node portátil e MCP
├── 04-IDENTIDADE-VISUAL/           Ícones e identidade da interface
├── 05-APLICACAO/                   Serviços de aplicação
├── 06-SERVIDOR-LOCAL/              Supervisor e cliente do servidor local
├── 07-CONFIGURACOES/               Preferências e agentes persistidos
├── 08-AGENTES/                     Perfis de agentes e subpastas reservadas
├── 09-HISTORICO/                   Conversas e perfil Electron
├── 10-MEMORIA/                     Módulo reservado para memória local
├── 11-BANCO-DE-DADOS/              Módulo reservado para dados estruturados
├── 12-FERRAMENTAS/                 Distribuições e ambiente de desenvolvimento
├── 13-LOGS/                        Relatórios operacionais correntes
├── 14-BACKUP/                      Reservado; backups completos ficam fora da raiz
├── 15-INSTALADOR/                  Instalador e artefatos de distribuição
└── ORION IA - Interface Atual.lnk  Atalho para os fontes locais
```

As subpastas de `08-AGENTES` são reservadas para os perfis de agente. `10-MEMORIA` e `11-BANCO-DE-DADOS` estão vazios por serem módulos reservados; `14-BACKUP` contém apenas a política de armazenamento. Diretórios técnicos vazios de runtimes de terceiros em `12-FERRAMENTAS` são preservados porque fazem parte das respectivas distribuições.

## Aplicação Electron

Na pasta `01-INTERFACE`:

```text
01-INTERFACE/
├── main.js               Entrada Electron e registro de IPC
├── preload.js            Ponte de APIs limitadas
├── renderer.js           Conversas, painéis e integração visual
├── index.html            Estrutura da interface
├── styles.css            Tema e geometria da árvore
├── package.json          Comandos e empacotamento
├── package-lock.json     Dependências fixadas
├── assets/               Ícone e animação da identidade
├── config/
│   ├── security/workspaces.json
│   └── tools/registry.json
├── docs/
│   ├── architecture/GERENCIADOR-CENTRAL-DE-FERRAMENTAS.md
│   └── ESTRUTURA-DO-PROJETO.md
├── src/
│   ├── main/services/
│   │   ├── filesystem-tree.cjs
│   │   └── tool-manager/index.cjs
│   └── renderer/filesystem-tree.js
└── test/
    ├── fixtures/         Raiz vazia usada pelos testes de árvore
    └── unit/
```

Os manifestos do Electron permanecem dentro de `01-INTERFACE`; os manifestos do MCP permanecem em `03-MOTOR-IA\mcp-filesystem`. O `node_modules` de cada um não é fundido.

O aplicativo localiza o repositório pela pasta `D:\ORION IA`, com `02-MODELOS`, `03-MOTOR-IA` e `01-INTERFACE`. Preferências e agentes ficam em `07-CONFIGURACOES`; conversas e perfil Electron em `09-HISTORICO`; o log do servidor em `13-LOGS`.

## Árvore de diretórios

O painel Arquivos mostra diretórios reais, com expansão sob demanda, conexões pontilhadas, seleção e teclado. A raiz inicia recolhida; expandir a raiz exibe os 15 módulos e o atalho. Cada pasta abre somente quando clicada; as demais permanecem recolhidas. A tabela lateral identifica nomes e tipos, sem abrir ou ler conteúdo de arquivos.

- `src/main/services/filesystem-tree.cjs`: validação de caminhos, leitura assíncrona de um nível, páginas limitadas, cursores e erros sanitizados.
- `main.js`: canais `orion:filesystem:root` e `orion:filesystem:list`, limitados ao frame principal e ao documento esperado.
- `preload.js`: métodos específicos; não expõe filesystem, shell, canais arbitrários ou operações de escrita.
- `src/renderer/filesystem-tree.js`: estado de expansão, seleção, carregamento, atualização e navegação por teclado.
- `styles.css`: conectores relativos à altura das linhas e à hierarquia; não usa coordenadas fixas da página.

A raiz autorizada inicialmente é `D:\ORION IA`; o renderer não escolhe novas raízes. Caminhos são confinados lexicalmente e pelo destino real. Links e junctions conhecidos não são percorridos. Nomes sensíveis são omitidos; isso não equivale a detectar todo dado privado em nomes arbitrários. As APIs Node revalidam os caminhos, mas não oferecem isolamento atômico contra substituições concorrentes de diretórios ou todos os reparse points do Windows.

Cada página examina até 200 entradas, inclusive as omitidas. A ordenação é aplicada aos itens já consultados, não ao diretório inteiro antes da primeira página. Cursores expiram após dois minutos de inatividade; o serviço limita a oito leitores e fecha handles na conclusão, expiração ou encerramento. Se uma página falhar, a interface identifica a última listagem válida e pede atualização; itens de caminhos indisponíveis ou negados ficam ocultos até uma consulta válida.

A árvore independe do servidor de inferência. O botão de consulta pelo agente mantém o fluxo MCP existente e suas aprovações para leitura de conteúdo.

A atualização manual relê pastas expandidas/selecionadas. A atualização periódica relê apenas a pasta selecionada a cada cinco segundos enquanto o painel está ativo e a janela visível. Expansão, seleção, foco e rolagem são preservados quando a estrutura permanece compatível.

## Execução e testes

Na pasta `01-INTERFACE`:

```text
npm start
npm test
node test/unit/tool-manager-smoke.cjs
npm run dist
```

`npm test` executa os testes unitários, não a verificação operacional de executáveis. O smoke consulta programas reais. A compilação inclui os dois módulos da árvore, explicitamente presentes no manifesto. Os instaladores existentes não se atualizam quando o código-fonte é editado; o pacote precisa ser reconstruído para refletir a estrutura.

## Preservação e recuperação

Os pontos de entrada permaneceram na raiz da interface para preservar inicialização, imports, recursos e empacotamento.

O backup completo anterior à organização está fora da raiz do projeto, em `D:\BACKUPS_ORION\ORION_IA_PRE_LIMPEZA_*`, com validação de contagens e SHA-256. Relatórios operacionais antigos, checkpoints e artefatos de teste não permanecem dentro da raiz ativa; o relatório desta organização está em `13-LOGS`. O instalador 0.2.4 em `15-INSTALADOR/RELEASES/0.2.4` é o build atual: usa a árvore 01- a 15-, inicia o servidor local automaticamente ao abrir a interface, serializa as transições local/nuvem e encerra o llama-server ao ativar um modelo na nuvem, liberando a RAM e a porta 8081, com reativação ao voltar para um modelo local; ao fechar a janela, encerra o llama-server e seus processos filhos. O instalador 0.2.3 permanece preservado em `15-INSTALADOR`. O pacote 0.2.2 na mesma pasta é histórico e não contém o desligamento automático do servidor local no modo nuvem; o 0.2.1 e o 0.2.0, anteriores, não devem ser usados com a estrutura atual.

Alterar permissões Windows, adicionar raízes, atualizar dependências, mover dados persistentes ou migrar entradas exige autorização específica e validação dos consumidores. Os achados da auditoria anterior não relacionados à árvore continuam registrados; esta estrutura não constitui certificação de segurança de todo o aplicativo.
