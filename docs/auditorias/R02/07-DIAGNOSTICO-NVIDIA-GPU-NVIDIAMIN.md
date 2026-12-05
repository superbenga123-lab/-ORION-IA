# R02 — Diagnóstico NVIDIA, GPU e busca exata NVIDIAMIN

## 1. Busca solicitada: NVIDIAMIN

Foi feita uma consulta de código GitHub para o termo exato NVIDIAMIN no repositório superbenga123-lab/-ORION-IA. O resultado retornou total_count: 0, porém incomplete_results: true. Portanto:
- não houve correspondência retornada;
- a consulta não garante ausência em todos os arquivos;
- os módulos críticos de runtime foram inspecionados manualmente.

Consultas adicionais a CUDA, cuDNN, NVENC e remote-debugging-port também retornaram zero itens com incomplete_results:true; tratar como indício, não como prova absoluta de ausência.

## 2. Evidência direta de CPU-only

06-SERVIDOR-LOCAL/process-supervisor.cjs constrói args para llama-server incluindo:
- --host 127.0.0.1
- --port 8081
- --ctx-size 8192
- --parallel 1
- --threads 8
- **--n-gpu-layers 0**
- --jinja

01-INTERFACE/main.js declara:
- engineStatusView.gpuLayers = 0;
- metricsAvailable = false;
- feature gpuOffload:false;
- feature runtimeMetrics:false;
- autoFitContext:false, memoryProfiles:false, hotSwap:false.

01-INTERFACE/index.html apresenta o campo “Camadas GPU” como readonly/disabled com mínimo/máximo 0; os outros controles de AutoFit, perfis de memória, hot swap, métricas e API estendida são desabilitados.

**Conclusão confirmada no código:** o runtime local configurado pelo repositório usa CPU e não habilita offload GPU nesta configuração.

## 3. NVIDIA NIM não é GPU local

O serviço CloudProviderService define endpoint HTTPS https://integrate.api.nvidia.com/v1, autenticação por API key e APIs de modelos/chat/SSE. Isso é inferência remota via NVIDIA NIM. Não demonstra CUDA, cuDNN, NVENC, driver local ou uso de VRAM no computador.

## 4. Detecção de hardware e métricas

O Main expõe gpuLayers:0 e metricsAvailable:false; status de supervisor tem GPU null quando não existe provider de métricas. Não foi identificado fluxo ativo que enumere CUDA devices, consulta de driver, VRAM ou escolha de backend GPU nas partes críticas inspecionadas.

## 5. Assets/runtime e requisitos

- .gitignore exclui 03-MOTOR-IA/llama.cpp/, 02-MODELOS/ e 03-MOTOR-IA/NODE-PORTABLE/.
- O pacote Electron espera binário na variante llama-b12681-bin-win-cpu-x64, identificada como CPU x64.
- O modelo GGUF é fornecido como sidecar offline pelo processo do instalador documentado; não está no Git.
- O leia-me da instalação exige manter instalador e GGUF juntos e alerta que a origem exata da quantização não consta dos metadados e os termos/licença precisam ser confirmados antes de distribuição pública.
- O pacote de instalação é x64/NSIS por usuário e sem assinatura digital, segundo documentação versionada.

## 6. O que não é possível afirmar

Não foi acessado o computador Windows. Logo, GPU NVIDIA instalada, driver, CUDA runtime, cuDNN, VRAM, NVENC, compatibilidade com variante binária e desempenho são DESCONHECIDOS. Não foi iniciado llama-server, nem carregado modelo. Não foi instalado driver, runtime, modelo ou biblioteca.

## 7. Estado por capacidade

| Capacidade | Configurado no repo | Implementado no código inspecionado | Funcionamento no PC |
|---|---|---|---|
| CPU local llama.cpp | Sim, binário CPU esperado | Sim | NOT RUN |
| GPU offload local | Não nesta configuração; layers=0 | Flag UI false | NÃO CONFIRMADO NO HARDWARE |
| CUDA | Sem evidência conclusiva no snapshot pesquisado | Não encontrado no caminho ativo inspecionado | Desconhecido |
| cuDNN | Sem evidência conclusiva no snapshot pesquisado | Não encontrado no caminho ativo inspecionado | Desconhecido |
| NVENC | Sem evidência conclusiva no snapshot pesquisado | Não encontrado no caminho ativo inspecionado | Desconhecido |
| NVIDIA NIM | Endpoint e bridge NVIDIA | Sim, remoto | Request live NOT RUN |
| Termo exato NVIDIAMIN | Sem resultado retornado; busca incompleta | Não identificado no runtime ativo examinado | Não aplicável |

**Parecer:** a versão rastreada documenta e configura um runtime local CPU-only mais NVIDIA NIM remoto. Qualquer alegação de GPU local precisa de uma fase separada de requisito, binários/CUDA, detecção de hardware e testes no Windows.