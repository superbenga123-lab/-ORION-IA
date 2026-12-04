Option Explicit

Dim fso, shell, root, launcher, command, exitCode, logPath
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

root = fso.GetParentFolderName(WScript.ScriptFullName)
launcher = fso.BuildPath(root, "ORION IA - Desenvolvimento.cmd")
logPath = fso.BuildPath(root, "13-LOGS\LAUNCHER\development.log")

If Not fso.FileExists(launcher) Then
  MsgBox "O script de inicializacao do ORION IA nao foi encontrado:" & vbCrLf & launcher, vbCritical, "ORION IA"
  WScript.Quit 2
End If

command = "cmd.exe /d /s /c " & Chr(34) & Chr(34) & launcher & Chr(34) & Chr(34)
exitCode = shell.Run(command, 0, True)

If exitCode <> 0 Then
  MsgBox "Nao foi possivel iniciar o ORION IA." & vbCrLf & _
    "Codigo de erro: " & exitCode & vbCrLf & _
    "Registro: " & logPath, vbExclamation, "ORION IA"
  WScript.Quit exitCode
End If