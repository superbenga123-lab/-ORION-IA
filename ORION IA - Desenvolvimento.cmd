@echo off
setlocal
set "ORION_ROOT=%~dp0"
set "ORION_APP_ROOT=%~dp0"
set "ORION_RUNTIME_MODE=DEVELOPMENT"
set "ELECTRON=%~dp001-INTERFACE\node_modules\electron\dist\electron.exe"
set "LOG_DIR=%ORION_ROOT%13-LOGS\LAUNCHER"
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%" >nul 2>&1
set "LOG_FILE=%LOG_DIR%\development.log"
if not exist "%ELECTRON%" (
  echo ORION IA: Electron nao encontrado. Verifique 01-INTERFACE\node_modules.
  echo [%DATE% %TIME%] Falha: Electron nao encontrado em "%ELECTRON%".>> "%LOG_FILE%"
  exit /b 2
)
if not exist "%ORION_ROOT%01-INTERFACE\main.js" (
  echo ORION IA: estrutura do projeto invalida.
  echo [%DATE% %TIME%] Falha: main.js ausente em "%ORION_ROOT%01-INTERFACE".>> "%LOG_FILE%"
  exit /b 3
)
echo [%DATE% %TIME%] Iniciando modo DEVELOPMENT>> "%LOG_FILE%"
pushd "%ORION_ROOT%01-INTERFACE" || (
  echo ORION IA: nao foi possivel acessar a pasta da interface.
  echo [%DATE% %TIME%] Falha: nao foi possivel acessar "%ORION_ROOT%01-INTERFACE".>> "%LOG_FILE%"
  exit /b 4
)
start "" /b "%ELECTRON%" . %*
set "ORION_EXIT=%ERRORLEVEL%"
popd
if not "%ORION_EXIT%"=="0" echo [%DATE% %TIME%] Falha ao iniciar Electron, codigo %ORION_EXIT%.>> "%LOG_FILE%"
exit /b %ORION_EXIT%