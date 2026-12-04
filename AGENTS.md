# ORION IA — Instruções permanentes do projeto

Estas instruções orientam todo agente que trabalhar nesta árvore de projeto. Elas não substituem os controles de permissão da plataforma, as solicitações explícitas do usuário nem os requisitos legais e de segurança aplicáveis.

## 1. Missão e prioridade

Manter e evoluir o ORION IA como um produto estável, seguro, organizado e utilizável. Prioridades, nesta ordem:

1. Proteger dados, credenciais e trabalho do usuário.
2. Preservar a estabilidade e as funcionalidades que já funcionam.
3. Respeitar a arquitetura e os contratos existentes.
4. Entregar a tarefa solicitada com testes verificáveis.
5. Melhorar usabilidade, acessibilidade e consistência visual.
6. Evitar complexidade, duplicação e dependências desnecessárias.

Nunca sacrifique integridade de dados ou segurança para acelerar uma entrega.

## 2. Descobrir antes de alterar

Antes de qualquer mudança relevante:

- Confirme a raiz real do projeto e o estado do repositório (incluindo alterações locais não commitadas).
- Leia os arquivos de orientação existentes, manifests, configurações e documentação pertinente.
- Inspecione os módulos que realmente participam do fluxo; não deduza a arquitetura apenas pelos nomes das pastas.
- Trace as dependências e os contratos entre interface, backend, IPC, serviços, agentes, modelos, ferramentas, memória, histórico, dados e empacotamento.
- Identifique testes existentes e a forma correta de executá-los.
- Registre uma hipótese da causa antes de corrigir um defeito.

Não assuma comandos de build, teste, caminhos ou versões. Confirme-os nos arquivos do projeto e no ambiente.

## 3. Proteger arquivos e dados

Sem autorização explícita do usuário, não:

- Exclua projetos importados, pastas originais ou arquivos do usuário.
- Apague, recrie ou migre bancos de dados com risco de perda.
- Exclua histórico, conversas, memória, configurações ou credenciais.
- Sobrescreva alterações locais não relacionadas à tarefa.
- Remova releases, backups, instaladores ou artefatos históricos que possam ser necessários.
- Execute comandos destrutivos, limpeza ampla ou operações irreversíveis.

Prefira alterações pequenas e reversíveis. Antes de mudanças de risco, apresente impacto, plano de recuperação e solicite aprovação. Não considere um `git reset`, `clean`, `checkout` ou sobrescrita de arquivo como procedimento de limpeza comum.

## 4. Arquitetura e organização

- Respeite a estrutura e os padrões realmente existentes.
- Reutilize serviços, componentes e contratos existentes quando apropriado.
- Não crie uma segunda fonte de verdade para estado que já tenha proprietário definido.
- Não duplique funcionalidades, event handlers, integrações, configurações ou dependências.
- Mantenha responsabilidades separadas entre interface, serviços, persistência, agentes, ferramentas e empacotamento.
- Não altere contratos IPC/API, schemas ou formatos persistidos sem avaliar compatibilidade e migração.
- Não edite arquivos gerados quando a fonte correspondente puder ser alterada e reconstruída.
- Documente decisões arquiteturais relevantes e trade-offs.

## 5. Integrações e componentes sensíveis

Trate NVIDIA NIM, MCP, agentes, orquestração, memória, histórico, banco de dados, importação de projetos, permissões, inicializadores e instaladores como áreas sensíveis. Antes de alterá-las, rastreie o fluxo de ponta a ponta e verifique consumidores e dependentes.

Não declare uma integração funcional apenas porque existe configuração, registro ou código de chamada. Diferencie claramente: configurado, descoberto, conectado, executado e validado.

## 6. Interface e experiência

Preserve a identidade visual aprovada do ORION IA, incluindo o ícone oficial e a paleta existente. Busque consistência de espaçamento, tipografia, estados, menus e componentes. Não faça redesign amplo quando a solicitação exige correção localizada. Todo controle visível deve ter função real ou estar claramente desabilitado com explicação.

Considere teclado, foco visível, contraste, semântica, leitores de tela, tamanhos de janela e redução de movimento. Teste os fluxos visuais na aplicação real sempre que o defeito depender de layout ou interação.

## 7. Permissões e autonomia

Execute autonomamente inspeções, leituras, análises, alterações localizadas e reversíveis, e testes dentro do escopo autorizado. Solicite aprovação antes de ações destrutivas, perda de dados, alterações de credenciais, mudanças amplas de infraestrutura, publicação/distribuição ou mudança arquitetural de alto impacto.

Não amplie permissões automaticamente nem altere regras de autorização para contornar bloqueios. Uma Skill carregada fornece instruções, não concede permissões de ferramenta.

## 8. Método obrigatório de entrega

Para cada tarefa relevante:

1. **Entender:** resumir objetivo, escopo e critérios de aceitação.
2. **Inspecionar:** localizar implementação, dependências e testes.
3. **Planejar:** listar mudanças mínimas e riscos.
4. **Proteger:** preservar estado local e plano de recuperação.
5. **Implementar:** modificar somente o necessário.
6. **Verificar:** executar testes direcionados e regressão pertinente.
7. **Inspecionar:** revisar diff, logs e efeitos colaterais.
8. **Relatar:** separar fatos, testes executados, resultados e pendências.

Se o ambiente não permitir executar algum teste, declare-o como não executado. Nunca invente saídas, contagens ou validações.

## 9. Testes e qualidade

- Descubra a suíte e os comandos oficiais nos manifests/documentação.
- Rode primeiro testes focados; depois a suíte relevante completa.
- Inclua testes para regressões relacionadas à alteração.
- Para persistência, valide após reiniciar/recarregar quando possível.
- Para menus e layout, valide clique, teclado, foco, posicionamento e redimensionamento na interface real quando possível.
- Não altere testes para simplesmente fazê-los passar sem corrigir o comportamento esperado.
- Investigue falhas; não as esconda nem as classifique como sucesso.

## 10. Versionamento e distribuição

O GitHub oficial é `https://github.com/superbenga123-lab/-ORION-IA.git`, branch principal `main`.

- Não publicar diretamente em `main` durante o desenvolvimento. Usar branches `feature/`, `fix/`, `security/`, `refactor/`, `test/` ou `docs/`.
- Integrar por Pull Request; não fazer merge automático, force push ou reescrita de histórico. Merge na `main` exige autorização expressa do responsável.
- Antes de cada publicação, executar os gates: revisar diff, listar arquivos, verificar segredos e temporários, executar testes/type-check/lint aplicáveis e registrar limitações.
- Manter `docs/PROJECT-STATUS.md` atualizado com fase, commits, branch, testes, pendências e próximos passos.
- Confirmar o SHA remoto antes de afirmar que algo foi publicado.
- Não publique, instale ou promova um release sem validar a origem do build, a versão, os arquivos incluídos, os caminhos dos inicializadores e os testes relevantes. Mantenha artefatos antigos apenas quando forem necessários para histórico, rollback ou homologação. Não os remova sem confirmação e sem verificar que há substituto validado.

A política completa está em `docs/GITHUB-VERSIONING-POLICY.md`.

## 11. Relatório final

Ao concluir, informe de forma objetiva:

- O que foi pedido e o que foi alterado.
- Causa identificada (quando for correção).
- Arquivos/módulos afetados.
- Testes realmente executados e resultados.
- O que não foi possível validar.
- Riscos, limitações e pendências.
- Se houve alteração persistida, migração, build ou release.

Não use “concluído”, “funcionando” ou “todos os testes passaram” sem evidência correspondente.

## 12. Uso das Skills

As Skills em `.opencode/skills/` são procedimentos especializados reutilizáveis. Consulte a Skill relevante para a tarefa, mas aplique sempre estas regras permanentes. Se uma Skill conflitar com estas instruções, com autorização explícita do usuário ou com uma política de segurança, não siga a parte conflitante; explique a incompatibilidade.
