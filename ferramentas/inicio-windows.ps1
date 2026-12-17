# Windows: liga o PainelRobô (painel + robô) logo que você entra no Windows, por uma tarefa agendada.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File ferramentas\inicio-windows.ps1            instala
#   powershell -NoProfile -ExecutionPolicy Bypass -File ferramentas\inicio-windows.ps1 -Remover   desinstala
#
# Por que tarefa agendada e não a pasta shell:startup: o Windows só roda o que está na pasta de
# inicialização DEPOIS de todos os programas de inicialização do sistema (Teams, OneDrive, navegador...),
# o que pode levar minutos. A tarefa "ao fazer logon" roda logo no login.
# Não precisa de administrador: a tarefa é sua e só roda com você conectado.
param([switch]$Remover)

$nome = 'PainelRobo'
if ($Remover) {
  Unregister-ScheduledTask -TaskName $nome -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Tarefa '$nome' removida."
  return
}

$raiz = Split-Path -Parent $PSScriptRoot
$vbs = Join-Path $raiz 'iniciar.vbs'
if (-not (Test-Path $vbs)) { throw "Não achei $vbs" }

$usuario = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$acao = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`"" -WorkingDirectory $raiz
$gatilho = New-ScheduledTaskTrigger -AtLogOn -User $usuario
$quem = New-ScheduledTaskPrincipal -UserId $usuario -LogonType Interactive -RunLevel Limited
$config = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $gatilho -Principal $quem -Settings $config `
  -Description 'Liga o painel e o robô do PainelRobô ao entrar no Windows.' -Force | Out-Null
Write-Host "Tarefa '$nome' instalada: roda `"$vbs`" ao entrar no Windows."
Write-Host "Se você usava um atalho na pasta shell:startup, pode tirá-lo (rodar duas vezes não faz mal: o segundo vê a porta ocupada e sai)."
