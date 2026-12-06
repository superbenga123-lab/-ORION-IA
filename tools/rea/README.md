# Ferramentas REA — Hydra

Artefatos isolados para engenharia reversa do Hydra Visual Synth (identificação inferida pelo contexto audiovisual; confirme o alvo antes de integrar outro produto chamado Hydra).

- `hydra/PROTOCOL-MAP.md`: contratos REST/WS, segurança, dependências, licença e decisões.
- `devices/hydra_deck_emulator.py`: emulador HTTP REST local, estado volátil, sem WebGL ou execução de código.
- `tests/test_hydra_deck_emulator.py`: 22 testes de contrato.

Na raiz do repositório, execute:

```powershell
python -3 -m unittest discover -s tools/rea/tests -v
python -3 -m py_compile tools/rea/devices/hydra_deck_emulator.py tools/rea/tests/test_hydra_deck_emulator.py
```

Para iniciar a fixture:

```powershell
$env:HYDRA_DECK_TOKEN = 'substitua-por-um-token-local'
python -3 tools/rea/devices/hydra_deck_emulator.py --port 8140
```

O emulador é um dispositivo virtual de contrato, não uma instância Hydra conectada. Não executa JavaScript/GLSL, não abre URLs, não solicita câmera/microfone/tela, não gera frames, não renderiza shaders e não publica NDI/Syphon. As respostas identificam operações simuladas como `execution=not_performed`. O token é opcional; quando definido, deve acompanhar as chamadas de controle em `X-Hydra-Token`.
