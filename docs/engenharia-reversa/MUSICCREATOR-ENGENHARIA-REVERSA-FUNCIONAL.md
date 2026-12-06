# MusicCreator AI — engenharia reversa funcional e análise da API

**Revisão:** 2026-12-06  
**Produto:** https://www.musiccreator.ai/pt  
**Página pública da API:** https://www.musiccreator.ai/pt/open-api  
**Referência de API:** https://www.musiccreator.ai/open-api/docs  
**Tipo de investigação:** páginas públicas do produto, página oficial da API e documentação pública acessível. Nenhuma chamada API paga foi realizada.

## 1. Conclusão executiva

O MusicCreator apresenta no site uma suíte de criação e edição musical mais ampla que a superfície documentada da API pública. A página do produto anuncia texto-para-música, letra-para-música, foto-para-música, rap, editor MIDI, covers, remoção de vocais, separação de stems, BPM, masterização e áudio-para-MIDI. Já a página Open API confirma um serviço de músicas completas com voz, autenticação por chave API, geração assíncrona e uma tabela de preços por operação.

A página pública da API confirma quatro categorias comerciais — Generate, Extend, Cover e Replace —, mas não expõe no conteúdo acessível o contrato completo de cada rota. O único exemplo de rota e corpo integralmente visível na página é a geração. Portanto, não se deve implementar endpoints de extensão, cover, substituição, polling ou upload por suposição.

## 2. Recursos anunciados no site

| Recurso | O que a página pública descreve | Classificação |
|---|---|---|
| Texto para música | Transformar descrição textual em música | Site |
| Letra para música | Transformar letra escrita em canção | Site |
| Foto para música | Usar o clima de uma imagem como entrada criativa | Site |
| Texto para rap | Criar rap/flow a partir de texto | Site |
| Editor MIDI | Desenhar notas e alterar instrumentos | Site |
| Cover | Transformar uma música para uma voz/estilo | Site |
| Remixer / extensão / replace | Ferramentas anunciadas na navegação do produto | Site |
| Removedor de vocais | Separação/remoção de voz | Site |
| Separador de stems | Separar componentes de áudio | Site |
| Calculadora de BPM | Ferramenta dedicada a BPM | Site |
| Masterização | Ferramenta dedicada de masterização | Site |
| Áudio para MIDI | Conversão de áudio para MIDI | Site |
| Gerador de letras / voz de canto | Ferramentas anunciadas no menu | Site |

A existência de uma ferramenta no site não prova que ela esteja disponível pela API pública. O site e a API são superfícies distintas, com autenticação, créditos, limites, contratos e direitos potencialmente diferentes.

## 3. API pública — dados confirmados

### 3.1 Endereço e autenticação

- URL base publicada: https://www.musiccreator.ai/openapi/v1
- Autenticação no exemplo oficial: cabeçalho Authorization: Bearer $MUSICCREATOR_API_KEY
- Tipo de conteúdo do exemplo: application/json
- A API requer uma chave criada no painel do fornecedor.
- A página diz que a integração é assíncrona: submeter a tarefa e consultar seu estado até terminar; o tempo normalmente indicado é de 1–2 minutos.

### 3.2 Exemplo oficial visível de geração

A página oficial mostra a rota:

    POST https://www.musiccreator.ai/openapi/v1/music/generate

O corpo demonstrado pela página é:

    {
      "model": "V2_5",
      "mode": "simple",
      "prompt": "A warm acoustic folk song about a journey",
      "instrumental": false
    }

Esse é um exemplo documentado, não uma validação executada contra o serviço. Os campos e valores são os que a página apresenta; campos adicionais não devem ser inventados.

### 3.3 Operações e preço público

| Operação anunciada | Preço publicado por chamada | Detalhe de endpoint verificado |
|---|---:|---|
| Generate | US$ 0,10 | Sim: POST /music/generate |
| Extend | US$ 0,10 | Não; rota e schema completos não confirmados |
| Cover | US$ 0,10 | Não; rota e schema completos não confirmados |
| Replace | US$ 0,05 | Não; rota e schema completos não confirmados |

A página também informa:
- carregamentos de saldo a partir de US$ 5;
- saldo que não expira;
- reembolso automático de tarefas que falharem;
- upload, consulta de status e consulta de saldo sem custo.

A tabela é preço publicado pela página da API, não uma cotação executada. O custo total de uma produção depende do número de chamadas, modelos, tentativas e eventuais operações subsequentes.

## 4. Lacunas de documentação da API

A página vinculada “MusicCreator Music API Reference” foi encontrada, mas o conteúdo técnico completo não ficou acessível nesta leitura pública: a extração retornou apenas o título da documentação. Assim, permanecem sem verificação independente:

- rota e corpo de Extend;
- rota e corpo de Cover;
- rota e corpo de Replace;
- rota e schema de consulta de estado;
- upload e formatos aceitos;
- download/retorno dos arquivos;
- endpoint e formato de consulta de saldo;
- lista de modelos e respectivos limites;
- campos opcionais/obrigatórios por modo;
- duração máxima por operação;
- cancelamento;
- códigos de erro, rate limits e idempotência;
- retenção dos arquivos;
- termos e licença aplicáveis especificamente à API.

A existência de uma tabela de preços para as operações não é suficiente para deduzir nomes de rota ou schemas. Antes de implementar o adaptador real, obter a documentação técnica integral do fornecedor ou uma OpenAPI oficial e versionada.

## 5. Site versus API — regra de interpretação

**Não considerar API confirmada só porque o site oferece o botão.** A matriz abaixo deve orientar a integração:

| Capacidade | Site público | API pública confirmada nesta revisão |
|---|---|---|
| Texto para música | Sim | Geração anunciada; exemplo de rota disponível |
| Letra para música | Sim | Campo lyrics/contracto específico não visível no exemplo público atual |
| Música instrumental | Sim | Campo instrumental aparece no exemplo da geração |
| Música com voz | Sim | API se anuncia como capaz de criar músicas completas com vocais |
| Foto para música | Sim | Não confirmado |
| Texto para rap | Sim | Não confirmado como modo/endpoint separado |
| Cover | Sim | Operação anunciada e preço publicado; schema não confirmado |
| Extend | Sim | Operação anunciada e preço publicado; schema não confirmado |
| Replace | Sim | Operação anunciada e preço publicado; schema não confirmado |
| Separação de stems | Sim | Não confirmado |
| Remoção de vocais | Sim | Não confirmado |
| MIDI Editor | Sim | Não confirmado |
| Áudio para MIDI | Sim | Não confirmado |
| Masterização | Sim | Não confirmado |
| Cálculo de BPM | Sim | Não confirmado |

## 6. Direitos e licença — ponto que requer cautela

O site anuncia música “livre de royalties” e descreve uso comercial em páginas de produto. A página portuguesa de preços, na versão consultada, informa direitos comerciais para planos mensais e anuais, e diz que o PDF do certificado de licença comercial é baixável nos planos anuais. A página da API, entretanto, apresenta a pergunta “Posso usar as canções comercialmente?” sem resposta visível no conteúdo extraído.

Isso não permite concluir que os direitos do plano web se estendam automaticamente às chamadas API, nem que covers, uploads, stems ou faixas derivadas tenham as mesmas permissões. Para o ORION:
1. armazenar o identificador do pedido, provedor, modelo, plano/conta e data de geração;
2. arquivar o certificado/licença quando o contrato aplicável disponibilizar esse documento;
3. manter o estado de direitos como “pendente” até que o fornecedor confirme por escrito o escopo da API;
4. exigir que o usuário declare possuir direitos sobre áudio, letra, imagem, voz e referências enviadas;
5. não exibir um rótulo “comercialmente liberado” sem evidência específica para a operação e plano aplicáveis.

As condições de licença devem ser revalidadas no momento da integração; páginas promocionais não substituem os termos contratuais.

## 7. Adaptador futuro recomendado

O MusicCreator deve integrar-se por um adaptador independente, separado dos provedores de LLM atualmente configurados no ORION.

Responsabilidades previstas:
- validar e normalizar MusicGenerationRequest;
- obter autorização de custo no Main;
- submeter geração apenas depois da aprovação;
- registrar o identificador remoto da tarefa quando documentado;
- consultar estado segundo o contrato oficial;
- tratar timeout sem reenviar uma chamada potencialmente faturável;
- baixar e validar o arquivo final;
- registrar custo estimado/real e reembolso;
- registrar origem, modelo, parâmetros e licença;
- preservar o arquivo original e as revisões.

**Bloqueio de implementação:** não construir rotas presumidas para Extend/Cover/Replace nem para polling/download. A primeira integração pode limitar-se ao fluxo Generate confirmado, mas somente após obter schema oficial completo, testar em ambiente controlado e receber autorização explícita para consumir créditos.

## 8. Critério de homologação futura

- contrato de API e versão documentados;
- endpoints confirmados pelo fornecedor;
- credencial armazenada apenas no processo principal;
- custo e limites apresentados antes da chamada;
- aprovação vinculada ao payload, teto de custo e expiração;
- tratamento de tarefa assíncrona/idempotência;
- arquivo final recebido, validado e persistido;
- teste de falha/reembolso;
- direitos de uso definidos para a modalidade;
- sem exposição de chave ao Renderer.

## 9. Fontes oficiais consultadas

- Produto: https://www.musiccreator.ai/pt
- API: https://www.musiccreator.ai/pt/open-api
- Referência técnica: https://www.musiccreator.ai/open-api/docs
- Preços e FAQ: https://www.musiccreator.ai/pt/pricing

Consulta em 2026-12-06. A documentação técnica completa da API e a licença específica de saída API continuam como lacunas explícitas.
