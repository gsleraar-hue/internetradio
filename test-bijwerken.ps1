# Alleen voor de testcomputer van GitHub: installeert de vorige uitgave, start hem en werkt bij met het nieuwe installatieprogramma.
# Radio.exe blijft 40 seconden bezet, zoals op een drukke computer waar Windows oude processen traag opruimt.
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'Alleen bij GitHub gebruiken' }
$nieuw = (Get-Content package.json -Raw | ConvertFrom-Json).version
gh release download -R gsleraar-hue/internetradio -p 'Radio-installatie-*.exe' -D vorige
$exe = "$env:LOCALAPPDATA\Programs\radio\Radio.exe"
function Get-Versie { (Get-ItemProperty HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\* | Where-Object DisplayName -like 'Radio*').DisplayVersion }
Start-Process (Get-Item vorige\*.exe).FullName '/S' -Wait
"voor: $(Get-Versie)"
Start-Process $exe; Start-Sleep 8
"radio draait: $(@(Get-Process Radio).Count) processen"
$slot = Start-Job { param($p) $f = [IO.File]::Open($p, 'Open', 'Read', 'Read'); Start-Sleep 40; $f.Close() } -ArgumentList $exe
Start-Sleep 4
$t = Get-Date
Start-Process (Get-Item "installatie\Radio-installatie-$nieuw.exe").FullName '--updated /S --force-run'
while ((Get-Versie) -ne $nieuw -and ((Get-Date) - $t).TotalSeconds -lt 150) { Start-Sleep 2 }
Start-Sleep 12
"na: $(Get-Versie) in $([int]((Get-Date) - $t).TotalSeconds) s, programma $((Get-Item $exe).VersionInfo.ProductVersion), draait weer: $(@(Get-Process Radio -ErrorAction SilentlyContinue).Count) processen"
if ((Get-Versie) -ne $nieuw -or -not (Get-Item $exe).VersionInfo.ProductVersion.StartsWith($nieuw) -or -not (Get-Process Radio -ErrorAction SilentlyContinue)) { "BIJWERKEN MISLUKT"; exit 1 }
"bijwerken goed"
