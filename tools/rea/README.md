# Ferramentas REA — Hydra

Artefatos isolados para engenharia reversa do Hydra Visual Synth (identificação inferida pelo contexto audiovisual; confirme o alvo antes de integrar outro produto chamado Hydra).

- `hydra/PROTOCOL-MAP.md`: contratos REST/WS, browser bridge, segurança, dependências, licença e decisões.
- `devices/hydra_deck_emulator.py`: emulador HTTP REST local, estado volátil, sem WebGL ou execução de código.
- `devices/hydra_ws_emulator.py`: emulador RFC 6455 em loopback, com roles, mensagens e heartbeat.
- `tests/`: 40 testes de contrato (22 REST + 18 WebSocket).

Na raiz do repositório, execute:

```powershell
python -3 -m unittest discover -s tools/rea/tests -v
python -3 -m py_compile tools/rea/devices/hydra_deck_emulator.py tools/rea/devices/hydra_ws_emulator.py tools/rea/tests/test_hydra_deck_emulator.py tools/rea/tests/test_hydra_ws_emulator.py
```

Inicie as fixtures em terminais separados:

```powershell
$env:HYDRA_DECK_TOKEN = 'substitua-por-um-token-local'
python -3 tools/rea/devices/hydra_deck_emulator.py --port 8140
python -3 tools/rea/devices/hydra_ws_emulator.py --port 8141
```

Os emuladores são dispositivos virtuais de contrato, não uma instância Hydra conectada. Não executam JavaScript/GLSL, não abrem URLs, não solicitam câmera/microfone/tela, não geram frames, não renderizam shaders e não publicam NDI/Syphon. O REST usa estado em memória; o WebSocket valida handshake, texto JSON, papéis e mensagens. Resultados REST identificam operações simuladas como `execution=not_performed`.
