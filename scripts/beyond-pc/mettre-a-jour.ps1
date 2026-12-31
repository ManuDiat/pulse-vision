# Met à jour les news de Pulse Vision dans Beyond, sans IA. Lancé toutes les heures par le Planificateur de tâches.
# Lit /api/beyond avec la clé chiffrée par Windows, contrôle tout, puis remplace news.jsonl d'un seul coup.
# Au moindre défaut, l'ancien fichier reste en place et l'échec est noté (journal.csv, etat.json, notification Windows).
param(
    [string]$Adresse = 'https://pulse-vision-ten.vercel.app/api/beyond',
    [string]$Cible = 'D:\datachest\echange\pulse-vision\news.jsonl',
    [string]$Donnees,
    [int]$AttenteReprise = 120,
    [switch]$SansNotification
)
$ErrorActionPreference = 'Stop'
if (-not $Donnees) { $Donnees = Join-Path $PSScriptRoot 'donnees' }
$utf8 = New-Object Text.UTF8Encoding($false, $true)
$codeCle = 3   # code de sortie : clé absente ou refusée

function Lire-Cle {
    $f = Join-Path $Donnees 'cle-chiffree.txt'
    if (-not (Test-Path $f)) { throw 'CLE : aucune clé enregistrée, lancer installer.ps1' }
    try { $s = ConvertTo-SecureString ([IO.File]::ReadAllText($f).Trim()) }
    catch { throw 'CLE : clé enregistrée illisible, lancer installer.ps1 -NouvelleCle' }
    return (New-Object Net.NetworkCredential('', $s)).Password
}

function Lire-News([string]$cle) {
    Add-Type -AssemblyName System.Net.Http
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $h = New-Object Net.Http.HttpClientHandler
    $h.AllowAutoRedirect = $false   # la clé ne part jamais vers une autre adresse
    $c = New-Object Net.Http.HttpClient($h)
    try {
        $c.Timeout = [TimeSpan]::FromSeconds(60)
        $c.MaxResponseContentBufferSize = 1MB
        $c.DefaultRequestHeaders.Authorization = New-Object Net.Http.Headers.AuthenticationHeaderValue('Bearer', $cle)
        $r = $c.GetAsync($Adresse).GetAwaiter().GetResult()
        $code = [int]$r.StatusCode
        if ($code -eq 401) { throw 'CLE : refusée par le site (401), clé fausse ou site pas encore redéployé' }
        if ($code -ne 200) { throw "SITE : réponse $code" }
        return , $r.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    } finally { $c.Dispose() }
}

# Mêmes règles que le lecteur de Beyond : un seul défaut fait refuser tout le fichier
function Controler([byte[]]$octets) {
    try { $texte = $utf8.GetString($octets) } catch { throw 'FICHIER : pas en UTF-8' }
    if (-not $texte.EndsWith("`n")) { throw 'FICHIER : coupé (dernière ligne incomplète)' }
    $lignes = $texte.TrimEnd("`n").Split("`n")
    try { $objets = @($lignes | ForEach-Object { $_ | ConvertFrom-Json }) } catch { throw 'FICHIER : ligne illisible' }
    $tete = $objets[0]
    if ($tete.format -ne 1) { throw 'FICHIER : format inconnu' }
    $news = @($objets | Select-Object -Skip 1)
    if ($news.Count -lt 1 -or $news.Count -gt 200) { throw "FICHIER : $($news.Count) news" }
    if ($tete.nombre -ne $news.Count) { throw "FICHIER : $($news.Count) news au lieu de $($tete.nombre)" }
    $maj = [DateTimeOffset]$tete.maj
    $maintenant = [DateTimeOffset]::Now
    if ($maj -lt $maintenant.AddMinutes(-30) -or $maj -gt $maintenant.AddMinutes(10)) { throw "FICHIER : heure anormale ($($tete.maj)), horloge du PC ?" }
    $vus = @{}
    foreach ($n in $news) {
        if (-not $n.id -or $vus.ContainsKey($n.id)) { throw 'FICHIER : id absent ou en double' }
        $vus[$n.id] = $true
        if (-not $n.titre -or $n.titre.Length -gt 110) { throw "FICHIER : titre de $($n.id)" }
        if ($n.resume -and $n.resume.Length -gt 400) { throw "FICHIER : résumé de $($n.id)" }
        if (-not $n.source) { throw "FICHIER : source de $($n.id)" }
        if (@('ia', 'robotique', 'technologie') -notcontains $n.categorie) { throw "FICHIER : catégorie de $($n.id)" }
        if ($n.adresse -notlike 'https://*') { throw "FICHIER : adresse de $($n.id)" }
        $d = [DateTimeOffset]$n.date
        if ($d -gt $maj -or $d -lt $maj.AddHours(-48)) { throw "FICHIER : date de $($n.id)" }
    }
    return [pscustomobject]@{ nombre = $news.Count; maj = $maj.ToString('yyyy-MM-ddTHH:mm:sszzz') }
}

# Beyond voit l'ancien fichier ou le nouveau, jamais un fichier à moitié écrit
function Remplacer([byte[]]$octets) {
    if (-not (Test-Path (Split-Path $Cible))) { throw "PC : dossier absent, $(Split-Path $Cible)" }
    $tmp = Join-Path $Donnees 'news-nouveau.jsonl'
    [IO.File]::WriteAllBytes($tmp, $octets)
    for ($i = 1; ; $i++) {
        try {
            if (Test-Path $Cible) { [IO.File]::Replace($tmp, $Cible, [NullString]::Value) } else { [IO.File]::Move($tmp, $Cible) }
            return
        } catch {
            if ($i -ge 5) { throw "PC : news.jsonl impossible à remplacer ($($_.Exception.GetBaseException().Message))" }
            Start-Sleep -Seconds 2
        }
    }
}

function Prevenir([string]$texte) {
    if ($SansNotification) { return }
    try {
        [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
        $x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
        $t = $x.GetElementsByTagName('text')
        [void]$t.Item(0).AppendChild($x.CreateTextNode('Beyond : les news ne se mettent plus à jour'))
        [void]$t.Item(1).AppendChild($x.CreateTextNode($texte))
        $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show((New-Object Windows.UI.Notifications.ToastNotification($x)))
    } catch { Write-Host 'Notification Windows impossible.' }
}

[void](New-Item -ItemType Directory -Force $Donnees)
$fichierEtat = Join-Path $Donnees 'etat.json'
$journal = Join-Path $Donnees 'journal.csv'
$etat = $null
try { $etat = [IO.File]::ReadAllText($fichierEtat) | ConvertFrom-Json } catch { }
$dernierSucces = if ($etat) { $etat.dernier_succes } else { $null }
$echecs = if ($etat) { [int]$etat.echecs_de_suite } else { 0 }

$info = $null; $erreur = $null
try {
    $cle = Lire-Cle
    try { $octets = Lire-News $cle }
    catch {
        # Clé refusée : inutile d'insister. Sinon (réseau, 503), un seul nouvel essai.
        if ($_.Exception.Message -like 'CLE*') { throw }
        Start-Sleep -Seconds $AttenteReprise
        $octets = Lire-News $cle
    }
    $info = Controler $octets
    Remplacer $octets
} catch { $erreur = $_.Exception.GetBaseException().Message } finally { $cle = $null }

$heure = [DateTimeOffset]::Now.ToString('yyyy-MM-ddTHH:mm:sszzz')
if ($erreur) {
    $echecs++
    $ligne = "$heure;ECHEC;;;$($erreur -replace '[;\r\n]+', ' ')"
} else {
    $echecs = 0; $dernierSucces = $heure
    $ligne = "$heure;OK;$($info.nombre);$($info.maj);"
}
$json = [ordered]@{ resultat = $(if ($erreur) { 'ECHEC' } else { 'OK' }); dernier_essai = $heure; dernier_succes = "$dernierSucces"; echecs_de_suite = $echecs; detail = "$erreur" } | ConvertTo-Json
[IO.File]::WriteAllText($fichierEtat, $json, $utf8)
try {
    $lignes = @(if (Test-Path $journal) { [IO.File]::ReadAllLines($journal) | Select-Object -Skip 1 }) + $ligne
    $lignes = @('heure;resultat;nombre;maj;detail') + @($lignes | Select-Object -Last 1000)
    [IO.File]::WriteAllLines($journal, [string[]]$lignes, $utf8)
} catch { Write-Host 'Journal non écrit (fichier ouvert ailleurs ?).' }

if (-not $erreur) { Write-Host "OK : $($info.nombre) news, préparées à $($info.maj)"; exit 0 }
Write-Host "ECHEC : $erreur"
# Notification au 2e échec de suite, puis une fois par jour tant que ça dure
if ($echecs -eq 2 -or ($echecs -gt 2 -and ($echecs - 2) % 24 -eq 0)) { Prevenir "$echecs échecs de suite. $erreur" }
if ($erreur -like 'CLE*') { exit $codeCle }
exit 1
