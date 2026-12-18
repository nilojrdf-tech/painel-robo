' Windows: liga o painel e o robô em segundo plano, sem janela.
' Para ligar junto com o Windows: ferramentas\inicio-windows.ps1 (tarefa agendada; ver README e docs/COMECAR.md).
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = pasta
sh.Run "node """ & pasta & "\painel\painel-servidor.mjs""", 0, False
sh.Run "node """ & pasta & "\robo\robo_app.mjs""", 0, False
