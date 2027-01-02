# Essais du programme avec un faux site et une fausse clé, dans un dossier jetable. Ne touche ni au vrai fichier ni à la vraie clé.
# Avant : node serveur.mjs
param([Parameter(Mandatory)][string]$Dossier, [string]$Shell = 'powershell.exe', [string]$Programme)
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
$o = [IO.File]::ReadAllBytes($c); if ($o[0] -ne 123) { $script:rates++; Write-Host 'RATE le fichier commence par une marque' }
Essai '503 puis bon' '/reprise' 0 $true
Essai 'titre de 500 signes' '/titre-long' 0 $true
Essai '503' '/503' 1 $false
Essai 'compte faux' '/compte' 1 $false
Essai 'fichier coupe' '/coupe' 1 $false
Essai 'connexion coupee' '/coupure' 1 $false
Essai 'aucune news' '/vide' 1 $false
Essai 'page html' '/html' 1 $false
Essai 'fichier ancien' '/vieux' 1 $false
Essai 'titre trop long' '/titre' 1 $false
Essai 'adresse http' '/http' 1 $false
Essai 'titre en nombre' '/nombre' 1 $false
Essai 'nombre a vrai' '/vrai' 1 $false
Essai 'format a vrai' '/vrai-format' 1 $false
Essai 'adresse vide' '/adresse' 1 $false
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
if ($e.echecs_de_suite -ne 20 -or -not $e.derniere_alerte) { $script:rates++; Write-Host 'RATE etat.json' }
$alertes = @([IO.File]::ReadAllLines((Join-Path $d 'journal.csv')) -like '*notification*').Count
if ($alertes -ne 1) { $script:rates++; Write-Host "RATE $alertes alertes au lieu d'une" }
Mettre-Cle $bonne
[IO.File]::WriteAllText($c, 'ANCIEN')
$sortie = & $Shell -NoProfile -ExecutionPolicy Bypass -File $Programme -Adresse 'https://exemple.fr/api/beyond' -Cible $c -Donnees $d -AttenteReprise 1 -SansNotification 2>&1 | Out-String
if ($sortie -notlike '*adresse refus*') { $script:rates++; Write-Host "RATE autre adresse : $sortie" } else { Write-Host 'BON  cle jamais envoyee ailleurs' }
$verrou = New-Object Threading.Mutex($true, 'Local\PulseVisionBeyond')
Essai 'deux passages a la fois' '/ok' 1 $false
$verrou.ReleaseMutex(); $verrou.Dispose()
Essai 'apres le verrou' '/ok' 0 $true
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
# Fichiers de Beyond 2D : news.jsonl doit être remplacé et le code rester 0 dans tous les cas
$v2 = Join-Path $Dossier 'beyond-2d'; $s2 = Join-Path $d 'beyond-2d.json'; $e2 = Join-Path $d 'etat-2d.json'
Mettre-Cle $bonne
foreach ($x in $v2, $s2, $e2, (Join-Path $d 'journal-2d.csv')) { if (Test-Path $x) { Remove-Item -Recurse -Force $x } }
function Photo { if (-not (Test-Path $v2)) { return 'rien' }; return (Get-ChildItem $v2 | Sort-Object Name | ForEach-Object { "$($_.Name)=$((Get-FileHash $_.FullName).Hash.Substring(0, 8))" }) -join ' ' }
function Essai2D([string]$nom, [string]$cas, [bool]$bon, [int]$fichiers, [scriptblock]$aussi = { $true }) {
    [IO.File]::WriteAllText($c, 'ANCIEN')
    $avant = Photo
    $sortie = & $Shell -NoProfile -ExecutionPolicy Bypass -File $Programme -Adresse "http://127.0.0.1:4998/2d-$cas" -Cible $c -Donnees $d -AttenteReprise 1 -SansNotification 2>&1 | Out-String
    $code = $LASTEXITCODE
    $e = [IO.File]::ReadAllText($e2) | ConvertFrom-Json
    $liste = @(if (Test-Path $v2) { Get-ChildItem $v2 })
    $ok = $code -eq 0 -and [IO.File]::ReadAllText($c) -ne 'ANCIEN' -and ($e.resultat -eq 'OK') -eq $bon -and $liste.Count -eq $fichiers -and ($bon -or (Photo) -eq $avant) -and (& $aussi)
    if (-not $ok) { $script:rates++ }
    Write-Host "$(if ($ok) {'BON '} else {'RATE'}) 2D $nom : $($liste.Count) fichiers, $(($sortie.Trim() -split "`n")[0].Trim())"
}
function Somm { [IO.File]::ReadAllText((Join-Path $v2 'sommaire.json')) | ConvertFrom-Json }
Essai2D 'panne, rien encore' 'panne' $false 0
# 3 listes + 6 briefings + 6 détails + sommaire
Essai2D 'premier passage' 'ok' $true 16 { @((Somm).tranches).Count -eq 3 -and [IO.File]::ReadAllBytes((Join-Path $v2 'sommaire.json'))[0] -eq 123 }
$fixe = Join-Path $v2 ((Get-ChildItem $v2 -Filter 'details-*-2.json')[0].Name); $h1 = (Get-Item $fixe).LastWriteTimeUtc
Essai2D 'une partie a change' 'v2' $true 16 { (Get-Item $fixe).LastWriteTimeUtc -eq $h1 -and @(Get-ChildItem $v2 -Filter 'details-*-1.json' | Where-Object { [IO.File]::ReadAllText($_.FullName) -like '*"v":2*' }).Count -eq 3 }
foreach ($x in 'panne', 'coupe', 'compte', 'chemin', 'autre_nom', 'manque', 'illisible', 'gros', 'vieux', 'jamais_fini', 'zones_absentes', 'vide_24') { Essai2D $x $x $false 16 }
if (Test-Path (Join-Path $Dossier 'briefing-6.json')) { $script:rates++; Write-Host 'RATE ecrit hors du dossier' }
if (([IO.File]::ReadAllText($e2) | ConvertFrom-Json).echecs_de_suite -ne 12) { $script:rates++; Write-Host 'RATE etat-2d.json' }
Essai2D 'aucune news en 4 h' 'calme' $true 16 { [IO.File]::ReadAllText((Join-Path $v2 'briefing-4.json')) -like '*"zones":`[`]*' }
# Briefings de 3 et 7 jours pas envoyés : noté comme un échec, mais tout le reste est mis à jour et les anciens restent
function Version([string]$nom) { ([IO.File]::ReadAllText((Join-Path $v2 $nom)) | ConvertFrom-Json).v }
[IO.File]::WriteAllText($c, 'ANCIEN')
& $Shell -NoProfile -ExecutionPolicy Bypass -File $Programme -Adresse 'http://127.0.0.1:4998/2d-sans_longs' -Cible $c -Donnees $d -AttenteReprise 1 -SansNotification | Out-Null
$e = [IO.File]::ReadAllText($e2) | ConvertFrom-Json
$ok = $LASTEXITCODE -eq 0 -and $e.resultat -eq 'ECHEC' -and $e.detail -like '*72, 168 h*' -and (Version 'briefing-24.json') -eq 5 -and (Version 'briefing-72.json') -eq 4 -and @(Get-ChildItem $v2).Count -eq 16
if (-not $ok) { $script:rates++ }
Write-Host "$(if ($ok) {'BON '} else {'RATE'}) 2D sans les briefings longs : $($e.detail)"
Essai2D 'sans le briefing de 6 h' 'sans_6' $true 16
Essai2D 'en plusieurs fois' 'lots' $true 16
[IO.File]::WriteAllText((Join-Path $v2 'a-emmanuel.json'), '{}'); [IO.File]::WriteAllText((Join-Path $v2 'fil-2020-01-01-00.json'), '{}')
Essai2D 'moins de details, fichiers etrangers gardes' 'moins' $true 15 { Test-Path (Join-Path $v2 'a-emmanuel.json') }
Remove-Item $fixe -ErrorAction SilentlyContinue; Get-ChildItem $v2 -Filter 'details-*-1.json' | Select-Object -First 1 | Remove-Item
Essai2D 'detail disparu, redemande' 'moins' $true 15
# Un fichier tenu ouvert : échec noté, le reste intact au passage suivant
if ($env:OS -eq 'Windows_NT') {
    $v = [IO.File]::Open((Join-Path $v2 'briefing-24.json'), 'Open', 'Read', 'None'); $somm = (Get-FileHash (Join-Path $v2 'sommaire.json')).Hash
    [IO.File]::WriteAllText($c, 'ANCIEN')
    & $Shell -NoProfile -ExecutionPolicy Bypass -File $Programme -Adresse 'http://127.0.0.1:4998/2d-ok' -Cible $c -Donnees $d -AttenteReprise 1 -SansNotification
    $code = $LASTEXITCODE; $v.Dispose()
    $ok = $code -eq 0 -and [IO.File]::ReadAllText($c) -ne 'ANCIEN' -and ([IO.File]::ReadAllText($e2) | ConvertFrom-Json).resultat -eq 'ECHEC' -and (Get-FileHash (Join-Path $v2 'sommaire.json')).Hash -eq $somm -and -not (Test-Path (Join-Path $v2 '*.nouveau'))
    if (-not $ok) { $script:rates++ }
    Write-Host "$(if ($ok) {'BON '} else {'RATE'}) 2D fichier ouvert ailleurs : code $code, sommaire garde"
}
# Anciennes tranches : gardées 8 jours, puis effacées, seulement celles de ce programme
foreach ($x in $v2, $s2) { Remove-Item -Recurse -Force $x }
Essai2D 'tranches de 2 jours' 'vieilles' $true 16
Essai2D 'puis celles du jour' 'ok' $true 25 { $t = @((Somm).tranches | ForEach-Object { $_.nom }); $t.Count -eq 6 -and (($t | Sort-Object -Descending) -join ' ') -eq ($t -join ' ') }
foreach ($x in $v2, $s2) { Remove-Item -Recurse -Force $x }
Essai2D 'tranches de 10 jours' 'tres_vieilles' $true 16
[IO.File]::WriteAllText((Join-Path $v2 'fil-2020-01-01-00.json'), '{}')
Essai2D 'effacees au passage suivant' 'ok' $true 17 { @((Somm).tranches).Count -eq 3 -and (Test-Path (Join-Path $v2 'fil-2020-01-01-00.json')) }
Write-Host "Essais rates : $script:rates"
exit $script:rates
