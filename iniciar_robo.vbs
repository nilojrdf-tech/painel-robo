' Liga o app do robô em segundo plano, sem janela (tela em http://127.0.0.1:8770/).
' Se já estiver ligado, o app percebe a porta ocupada e sai sozinho.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = pasta
sh.Run "node """ & pasta & "\robo_app.mjs""", 0, False
