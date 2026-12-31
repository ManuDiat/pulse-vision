# Essais du programme avec un faux site et une fausse clé, dans un dossier jetable. Ne touche ni au vrai fichier ni à la vraie clé.
# Avant : node serveur.mjs
param([string]$Dossier, [string]$Shell = 'powershell.exe', [string]$Programme)
$ErrorActionPreference = 'Stop'
if (-not $Programme) { $Programme = Join-Path $PSScriptRoot 'mettre-a-jour.ps1' }
$d = Join-Path $Dossier 'donnees'; $c = Join-Path $Dossier 'news.jsonl'
[void](New-Item -ItemType Directory -Force $d)
function Mettre-Cle([string]$k) { [IO.File]::WriteAllText((Join-Path $d 'cle-chiffree.txt'), (ConvertFrom-SecureString (ConvertTo-SecureString $k -AsPlainText -Force))) }
$bonne = '0' * 40
$script:rates = 0
function Essai([string]$nom, [string]$chemin, [int]$code, [bool]$change, [string]$cible = $c, [string]$port = '4998') {
    [IO.File]::WriteAllText($c, 'ANCIEN')
    $sortie = & $Shell -NoProfile -ExecutionPolicy Bypass -File $Programme -Adresse "http://127.0.0.1:$port$chemin" -Cible $cible -Donnees $d -AttenteReprise 1 -SansNotification 2>&1 | Out-String
    $obtenu = $LASTEXITCODE
    $nouveau = [IO.File]::ReadAllText($c) -ne 'ANCIEN'
    $ok = ($obtenu -eq $code) -and ($nouveau -eq $change)
    if (-not $ok) { $script:rates++ }
    Write-Host "$(if ($ok) {'BON '} else {'RATE'}) $nom : code $obtenu, remplacé=$nouveau, $($sortie.Trim())"
}
Mettre-Cle $bonne
Essai 'lecture normale' '/ok' 0 $true
$o = [IO.File]::ReadAllBytes($c); Write-Host "     debut du fichier : $($o[0]) (123 attendu, donc sans marque)"
Essai '503 puis bon' '/reprise' 0 $true
Essai '503' '/503' 1 $false
Essai 'compte faux' '/compte' 1 $false
Essai 'fichier coupe' '/coupe' 1 $false
Essai 'connexion coupee' '/coupure' 1 $false
Essai 'aucune news' '/vide' 1 $false
Essai 'page html' '/html' 1 $false
Essai 'fichier ancien' '/vieux' 1 $false
Essai 'titre trop long' '/titre' 1 $false
Essai 'adresse http' '/http' 1 $false
Essai 'trop gros' '/gros' 1 $false
Essai 'renvoi ailleurs' '/renvoi' 1 $false
Essai 'site eteint' '/ok' 1 $false $c '4997'
Essai 'dossier absent' '/ok' 1 $false (Join-Path $Dossier 'absent/news.jsonl')
Mettre-Cle ('1' * 40)
Essai 'mauvaise cle' '/ok' 3 $false
[IO.File]::WriteAllText((Join-Path $d 'cle-chiffree.txt'), 'abc')
Essai 'cle abimee' '/ok' 3 $false
Remove-Item (Join-Path $d 'cle-chiffree.txt')
Essai 'sans cle' '/ok' 3 $false
$e = [IO.File]::ReadAllText((Join-Path $d 'etat.json')) | ConvertFrom-Json
Write-Host "Etat : $($e.resultat), $($e.echecs_de_suite) echecs de suite (16 attendus), dernier succes $($e.dernier_succes)"
if ($env:OS -eq 'Windows_NT') {
    Mettre-Cle $bonne
    [IO.File]::WriteAllText($c, 'ANCIEN')
    $v = [IO.File]::Open($c, 'Open', 'Read', 'None')
    & $Shell -NoProfile -ExecutionPolicy Bypass -File $Programme -Adresse 'http://127.0.0.1:4998/ok' -Cible $c -Donnees $d -AttenteReprise 1 -SansNotification
    $code = $LASTEXITCODE; $v.Dispose()
    $ok = $code -eq 1 -and [IO.File]::ReadAllText($c) -eq 'ANCIEN'
    if (-not $ok) { $script:rates++ }
    Write-Host "$(if ($ok) {'BON '} else {'RATE'}) fichier ouvert ailleurs : code $code, ancien garde"
}
Write-Host "Essais rates : $script:rates"
exit $script:rates
