# Met à jour les news de Pulse Vision dans Beyond, sans IA. Lancé toutes les heures par le Planificateur de tâches.
# Lit /api/beyond avec la clé chiffrée par Windows, contrôle tout, puis remplace news.jsonl d'un seul coup.
# Au moindre défaut, l'ancien fichier reste en place et l'échec est noté (journal.csv, etat.json, notification Windows).
# Ensuite, et à part, les fichiers du Briefing et du Fil pour Beyond 2D (dossier beyond-2d\, à côté de news.jsonl) :
# leur échec ne change rien à news.jsonl ; il est noté dans journal-2d.csv et etat-2d.json.
param(
    [string]$Adresse = 'https://pulse-vision-ten.vercel.app/api/beyond',   # autre valeur : faux site local des essais seulement
    [string]$Cible = 'D:\datachest\echange\pulse-vision\news.jsonl',
    [string]$Donnees,
    [string]$NomCle = 'cle-chiffree.txt',
    [int]$AttenteReprise = 120,
    [switch]$SansNotification
)
$ErrorActionPreference = 'Stop'
if (-not $Donnees) { $Donnees = Join-Path $PSScriptRoot 'donnees' }
$utf8 = New-Object Text.UTF8Encoding($false, $true)
$codeCle = 3   # code de sortie : clé absente ou refusée
$siteOfficiel = 'https://pulse-vision-ten.vercel.app/api/beyond'

function Lire-Cle {
    if ($Adresse -ne $siteOfficiel -and $Adresse -notmatch '^http://127\.0\.0\.1:\d+/') { throw 'PC : adresse refusée, la clé ne part que vers Pulse Vision' }
    $f = Join-Path $Donnees $NomCle
    if (-not (Test-Path $f)) { throw 'CLE : aucune clé enregistrée, lancer installer.ps1' }
    try { $s = ConvertTo-SecureString ([IO.File]::ReadAllText($f).Trim()) }
    catch { throw 'CLE : clé enregistrée illisible, lancer installer.ps1 -NouvelleCle' }
    return (New-Object Net.NetworkCredential('', $s)).Password
}

function Lire-News([string]$cle, [string]$url = $Adresse, [long]$max = 1MB) {
    Add-Type -AssemblyName System.Net.Http
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $h = New-Object Net.Http.HttpClientHandler
    $h.AllowAutoRedirect = $false   # la clé ne part jamais vers une autre adresse
    $h.AutomaticDecompression = [Net.DecompressionMethods]::GZip
    $c = New-Object Net.Http.HttpClient($h)
    try {
        $c.Timeout = [TimeSpan]::FromSeconds(60)
        $c.MaxResponseContentBufferSize = $max
        $c.DefaultRequestHeaders.Authorization = New-Object Net.Http.Headers.AuthenticationHeaderValue('Bearer', $cle)
        $r = $c.GetAsync($url).GetAwaiter().GetResult()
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
    if (($tete.format -isnot [int] -and $tete.format -isnot [long]) -or $tete.format -ne 1) { throw 'FICHIER : format inconnu' }
    $news = @($objets | Select-Object -Skip 1)
    if ($news.Count -lt 1 -or $news.Count -gt 200) { throw "FICHIER : $($news.Count) news" }
    if (($tete.nombre -isnot [int] -and $tete.nombre -isnot [long]) -or $tete.nombre -ne $news.Count) { throw "FICHIER : $($news.Count) news au lieu de $($tete.nombre)" }
    $maj = [DateTimeOffset]$tete.maj
    $maintenant = [DateTimeOffset]::Now
    if ($maj -lt $maintenant.AddMinutes(-30) -or $maj -gt $maintenant.AddMinutes(10)) { throw "FICHIER : heure anormale ($($tete.maj)), horloge du PC ?" }
    $vus = @{}
    foreach ($n in $news) {
        foreach ($champ in 'id', 'titre', 'source', 'categorie', 'adresse', 'date') {
            if ($n.$champ -isnot [string] -and $n.$champ -isnot [datetime] -or -not "$($n.$champ)".Trim()) { throw "FICHIER : $champ absent ou anormal" }
        }
        if ($vus.ContainsKey($n.id)) { throw 'FICHIER : id en double' }
        $vus[$n.id] = $true
        if ($n.titre.Length -gt 1000) { throw "FICHIER : titre de $($n.id)" }
        if ($n.resume -and $n.resume.Length -gt 400) { throw "FICHIER : résumé de $($n.id)" }
        if (@('ia', 'robotique', 'technologie') -notcontains $n.categorie) { throw "FICHIER : catégorie de $($n.id)" }
        if ($n.adresse -notmatch '^https://[^\s/]+\.[^\s]+$') { throw "FICHIER : adresse de $($n.id)" }
        $d = [DateTimeOffset]$n.date
        if ($d -gt $maj -or $d -lt $maj.AddHours(-48)) { throw "FICHIER : date de $($n.id)" }
    }
    return [pscustomobject]@{ nombre = $news.Count; maj = $maj.ToString('yyyy-MM-ddTHH:mm:sszzz') }
}

# Beyond voit l'ancien fichier ou le nouveau, jamais un fichier à moitié écrit
function Remplacer([byte[]]$octets) {
    if (-not (Test-Path (Split-Path $Cible))) { throw "PC : dossier absent, $(Split-Path $Cible)" }
    $tmp = Join-Path $Donnees 'news-nouveau.jsonl'
    $ancien = Join-Path $Donnees 'news-ancien.jsonl'
    [IO.File]::WriteAllBytes($tmp, $octets)
    for ($i = 1; ; $i++) {
        try {
            if (Test-Path $Cible) { [IO.File]::Replace($tmp, $Cible, $ancien) } else { [IO.File]::Move($tmp, $Cible) }
            return
        } catch {
            # Windows peut échouer à mi-chemin : l'ancien fichier est alors dans la copie, on le remet
            if (-not (Test-Path $Cible) -and (Test-Path $ancien)) { [IO.File]::Copy($ancien, $Cible) }
            if ($i -ge 5) { throw "PC : news.jsonl impossible à remplacer ($($_.Exception.GetBaseException().Message))" }
            Start-Sleep -Seconds 2
        }
    }
}

function Prevenir([string]$texte, [string]$titre = 'Beyond : les news ne se mettent plus à jour') {
    if ($SansNotification) { return 'coupée' }
    try {
        [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
        $x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
        $t = $x.GetElementsByTagName('text')
        [void]$t.Item(0).AppendChild($x.CreateTextNode($titre))
        [void]$t.Item(1).AppendChild($x.CreateTextNode($texte))
        $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show((New-Object Windows.UI.Notifications.ToastNotification($x)))
        return 'envoyée'
    } catch { return 'impossible' }
}

# ---------- Briefing et Fil pour Beyond 2D (format 1 d'Atlas, briefing-et-fil.md) ----------
$Dossier2D = Join-Path (Split-Path $Cible) 'beyond-2d'
$suivi2D = Join-Path $Donnees 'beyond-2d.json'   # ce que ce programme a écrit dans beyond-2d\ : lui seul y est effacé
$nomTranche = '\d{4}-\d\d-\d\d-(?:00|06|12|18)'
$durees = 4, 6, 12, 24, 72, 168   # un Briefing par durée, en heures
$nomFichier2D = "^(?:briefing-(?:$($durees -join '|'))|fil-$nomTranche|details-$nomTranche-[1-6]|sommaire)\.json$"
$joursGardes = 8

function Entier($x) { return ($x -is [int] -or $x -is [long]) -and $x -ge 0 }

# Réponse du site : une ligne d'en-tête, puis une ligne par fichier, « nom<tabulation>contenu ». Un seul défaut fait tout refuser.
function Controler-2D([byte[]]$octets) {
    try { $texte = $utf8.GetString($octets) } catch { throw '2D : pas en UTF-8' }
    if (-not $texte.EndsWith("`n")) { throw '2D : réponse coupée' }
    $lignes = $texte.Substring(0, $texte.Length - 1).Split("`n")
    try { $tete = $lignes[0] | ConvertFrom-Json } catch { throw '2D : en-tête illisible' }
    if (-not (Entier $tete.format) -or $tete.format -ne 1) { throw '2D : format inconnu' }
    if (-not (Entier $tete.nombre) -or $tete.nombre -ne $lignes.Count - 1) { throw "2D : $($lignes.Count - 1) fichiers au lieu de $($tete.nombre)" }
    if (-not (Entier $tete.reste)) { throw '2D : reste absent' }
    $maj = [DateTimeOffset]$tete.maj
    if ($maj -lt [DateTimeOffset]::Now.AddMinutes(-30) -or $maj -gt [DateTimeOffset]::Now.AddMinutes(10)) { throw "2D : heure anormale ($($tete.maj)), horloge du PC ?" }
    $tranches = @{}
    foreach ($t in @($tete.tranches)) {
        if ("$($t.nom)" -notmatch "^$nomTranche$" -or -not (Entier $t.presse) -or -not (Entier $t.x) -or -not (Entier $t.details) -or $t.details -lt 1 -or $t.details -gt 6) { throw '2D : tranche anormale' }
        $tranches[$t.nom] = $t
    }
    if (-not $tranches.Count) { throw '2D : aucune tranche' }
    $empreintes = @{}
    foreach ($e in $tete.empreintes.PSObject.Properties) {
        if ($e.Name -notmatch "^details-$nomTranche-[1-6]\.json$" -or $e.Value -notmatch '^[0-9a-f]{16}$') { throw '2D : empreinte anormale' }
        $empreintes[$e.Name] = $e.Value
    }
    $fichiers = @{}
    foreach ($ligne in ($lignes | Select-Object -Skip 1)) {
        $tab = $ligne.IndexOf("`t")
        if ($tab -lt 1) { throw '2D : ligne anormale' }
        $nom = $ligne.Substring(0, $tab)
        $contenu = $ligne.Substring($tab + 1)
        if ($nom -cnotmatch $nomFichier2D -or $nom -eq 'sommaire.json' -or $fichiers.ContainsKey($nom)) { throw '2D : nom de fichier refusé' }
        $o = $utf8.GetBytes($contenu)
        if ($o.Length -gt 950000) { throw "2D : $nom trop gros ($($o.Length) octets)" }
        try { $j = $contenu | ConvertFrom-Json } catch { throw "2D : $nom illisible" }
        if (-not (Entier $j.format) -or $j.format -ne 1) { throw "2D : format de $nom" }
        if ($nom -match "^fil-($nomTranche)\.json$") {
            $t = $tranches[$Matches[1]]
            if (-not $t -or $j.nom -ne $t.nom -or @($j.news).Count -ne $t.presse + $t.x) { throw "2D : contenu de $nom" }
        } elseif ($nom -match "^details-($nomTranche)-[1-6]\.json$") {
            if ($j.nom -ne $Matches[1] -or -not $empreintes.ContainsKey($nom)) { throw "2D : contenu de $nom" }
        } elseif ("briefing-$($j.heures).json" -ne $nom -or $j.zones -isnot [array] -or ($j.heures -eq 24 -and -not $j.zones.Count)) { throw "2D : contenu de $nom" }
        $fichiers[$nom] = $o
    }
    foreach ($nom in @('briefing-24.json') + @($tranches.Keys | ForEach-Object { "fil-$_.json" })) { if (-not $fichiers.ContainsKey($nom)) { throw "2D : $nom manque" } }
    foreach ($t in $tranches.Values) { for ($i = 1; $i -le $t.details; $i++) { if (-not $empreintes.ContainsKey("details-$($t.nom)-$i.json")) { throw "2D : details-$($t.nom)-$i.json manque" } } }
    return @{ maj = $maj; reste = $tete.reste; tranches = $tranches; empreintes = $empreintes; fichiers = $fichiers }
}

# Écrit à côté sous un autre nom, puis remplace d'un coup. Ne touche pas un fichier déjà identique. Renvoie $true s'il a changé.
function Poser-2D([string]$nom, [byte[]]$octets) {
    $f = Join-Path $Dossier2D $nom
    if ((Test-Path -LiteralPath $f) -and (Get-Item -LiteralPath $f).Length -eq $octets.Length) {
        try { if ([Linq.Enumerable]::SequenceEqual([byte[]][IO.File]::ReadAllBytes($f), $octets)) { return $false } } catch { }
    }
    $tmp = "$f.nouveau"
    [IO.File]::WriteAllBytes($tmp, $octets)
    for ($i = 1; ; $i++) {
        try {
            if (Test-Path -LiteralPath $f) { [IO.File]::Replace($tmp, $f, [NullString]::Value) } else { [IO.File]::Move($tmp, $f) }
            return $true
        } catch {
            if ($i -ge 5) {
                $m = $_.Exception.GetBaseException().Message
                try { if (Test-Path -LiteralPath $f) { [IO.File]::Delete($tmp) } } catch { }
                throw "PC : $nom impossible à remplacer ($m)"
            }
            Start-Sleep -Seconds 1
        }
    }
}

function Ecrire-Suivi2D($empreintes, $crees, $tranches) {
    $o = [ordered]@{ empreintes = $empreintes; fichiers = @($crees.Keys | Sort-Object); tranches = @($tranches) }
    $tmp = "$suivi2D.nouveau"
    [IO.File]::WriteAllText($tmp, ($o | ConvertTo-Json -Depth 5), $utf8)
    if (Test-Path $suivi2D) { [IO.File]::Replace($tmp, $suivi2D, [NullString]::Value) } else { [IO.File]::Move($tmp, $suivi2D) }
}

function Mettre-2D([string]$cle) {
    if (-not (Test-Path (Split-Path $Cible))) { throw "PC : dossier absent, $(Split-Path $Cible)" }
    $finAuPlusTard = [DateTime]::UtcNow.AddMinutes(3)   # la tâche planifiée s'arrête à 10 minutes, news.jsonl compris
    $empreintes = @{}; $crees = @{}; $anciennes = @()
    try {
        $s = [IO.File]::ReadAllText($suivi2D) | ConvertFrom-Json
        foreach ($e in $s.empreintes.PSObject.Properties) { $empreintes[$e.Name] = $e.Value }
        foreach ($n in @($s.fichiers)) { if ($n -cmatch $nomFichier2D) { $crees[$n] = $true } }
        $anciennes = @($s.tranches | Where-Object { $_ })
    } catch { }

    # Les fichiers de détails déjà là ne sont pas redemandés ; une réponse trop grosse arrive en plusieurs fois
    $recus = @{}
    for ($tour = 1; ; $tour++) {
        $connus = @($empreintes.Keys | Where-Object { $recus.ContainsKey($_) -or (Test-Path -LiteralPath (Join-Path $Dossier2D $_)) } | Sort-Object -Descending | Select-Object -First 40 | ForEach-Object { "$($_ -replace '^details-|\.json$', ''):$($empreintes[$_])" }) -join ','
        $url = "$Adresse/fichiers?connus=$connus"
        try { $octets = Lire-News $cle $url 8MB }
        catch {
            if ($_.Exception.Message -like 'CLE*') { throw }
            Start-Sleep -Seconds ([Math]::Min($AttenteReprise, 20))
            $octets = Lire-News $cle $url 8MB
        }
        $r = Controler-2D $octets
        foreach ($n in $r.fichiers.Keys) {
            $recus[$n] = $r.fichiers[$n]
            if ($r.empreintes.ContainsKey($n)) { $empreintes[$n] = $r.empreintes[$n] }
        }
        if ($r.reste -eq 0) { break }
        if ($tour -ge 8 -or [DateTime]::UtcNow -gt $finAuPlusTard) { throw "2D : encore $($r.reste) fichiers à recevoir" }
    }
    foreach ($n in $r.empreintes.Keys) { if ($empreintes[$n] -ne $r.empreintes[$n] -or (-not $recus.ContainsKey($n) -and -not (Test-Path -LiteralPath (Join-Path $Dossier2D $n)))) { throw "2D : $n manque" } }

    # Tranches plus anciennes que celles du site : gardées telles quelles pendant 8 jours
    $noms = [string[]]@($r.tranches.Keys); [Array]::Sort($noms, [StringComparer]::Ordinal)
    $limite = $r.maj.ToOffset([TimeSpan]::FromHours(4)).AddDays(-$joursGardes).ToString('yyyy-MM-dd-HH')
    $gardees = @($anciennes | Where-Object { $_.nom -match "^$nomTranche$" -and [string]::CompareOrdinal($_.nom, $noms[0]) -lt 0 -and [string]::CompareOrdinal($_.nom, $limite) -ge 0 -and (Test-Path -LiteralPath (Join-Path $Dossier2D "fil-$($_.nom).json")) } | Sort-Object nom -Descending)
    [Array]::Reverse($noms)
    $tranches = @($noms | ForEach-Object { $r.tranches[$_] }) + $gardees | ForEach-Object { [pscustomobject]@{ nom = "$($_.nom)"; presse = [int]$_.presse; x = [int]$_.x; details = [int]$_.details } }

    [void](New-Item -ItemType Directory -Force $Dossier2D)
    # Noté avant d'écrire : un passage interrompu n'oublie aucun fichier créé
    foreach ($n in @($recus.Keys) + 'sommaire.json') { $crees[$n] = $true }
    Ecrire-Suivi2D @{} $crees $anciennes
    $ecrits = 0
    foreach ($debut in 'details-', 'fil-', 'briefing-') {
        foreach ($n in @($recus.Keys | Where-Object { $_.StartsWith($debut) } | Sort-Object)) { if (Poser-2D $n $recus[$n]) { $ecrits++ } }
    }
    # Le sommaire en dernier : il ne cite que des fichiers déjà en place
    $liste = @($tranches | ForEach-Object { '{"nom":"' + $_.nom + '","presse":' + $_.presse + ',"x":' + $_.x + ',"details":' + $_.details + '}' }) -join ','
    $sommaire = '{"format":1,"maj":"' + $r.maj.ToString('yyyy-MM-ddTHH:mm:sszzz') + '","tranches":[' + $liste + ']}'
    if (Poser-2D 'sommaire.json' $utf8.GetBytes($sommaire)) { $ecrits++ }

    # Ménage : seulement des fichiers créés par ce programme et que le sommaire ne cite plus
    $utiles = @{ 'sommaire.json' = $true }
    foreach ($h in $durees) { $utiles["briefing-$h.json"] = $true }
    foreach ($t in $tranches) { $utiles["fil-$($t.nom).json"] = $true; for ($i = 1; $i -le $t.details; $i++) { $utiles["details-$($t.nom)-$i.json"] = $true } }
    $effaces = 0
    foreach ($n in @($crees.Keys)) {
        if ($utiles.ContainsKey($n)) { continue }
        try { [IO.File]::Delete((Join-Path $Dossier2D $n)); $crees.Remove($n); $effaces++ } catch { }
    }
    $restantes = @{}
    foreach ($n in @($empreintes.Keys)) { if ($r.empreintes.ContainsKey($n) -and $utiles.ContainsKey($n)) { $restantes[$n] = $empreintes[$n] } }
    Ecrire-Suivi2D $restantes $crees $tranches
    # Le reste est à jour, mais un Briefing absent doit se voir : compté comme un échec (6 h : bientôt retiré, pas exigé)
    $absents = @($durees | Where-Object { $_ -ne 6 -and -not $recus.ContainsKey("briefing-$_.json") })
    if ($absents) { throw "2D : Briefing de $($absents -join ', ') h pas envoyé par le site, le reste est à jour" }
    return [pscustomobject]@{ ecrits = $ecrits; effaces = $effaces; tranches = @($tranches).Count; octets = ($recus.Values | Measure-Object -Property Length -Sum).Sum; maj = $r.maj.ToString('yyyy-MM-ddTHH:mm:sszzz') }
}

# Toujours appelé après la fin de la mise à jour de news.jsonl, et sans effet sur elle ni sur le code de sortie
function Passer-2D {
    $etat2D = Join-Path $Donnees 'etat-2d.json'; $journal2D = Join-Path $Donnees 'journal-2d.csv'
    $avant = $null
    try { $avant = [IO.File]::ReadAllText($etat2D) | ConvertFrom-Json } catch { }
    $i2 = $null; $e2 = $null
    try { $i2 = Mettre-2D (Lire-Cle) } catch { $e2 = $_.Exception.GetBaseException().Message }
    $h2 = [DateTimeOffset]::Now.ToString('yyyy-MM-ddTHH:mm:sszzz')
    $n2 = if ($e2) { 1 + [int]$(if ($avant) { $avant.echecs_de_suite } else { 0 }) } else { 0 }
    $alerte2 = if ($e2 -and $avant) { "$($avant.derniere_alerte)" } else { '' }
    $ligne2 = if ($e2) { "$h2;ECHEC;;;;$($e2 -replace '[;\r\n]+', ' ')" } else { "$h2;OK;$($i2.ecrits);$($i2.octets);$($i2.tranches);$(if ($i2.effaces) { "$($i2.effaces) effacés" })" }
    # Alerte au 3e échec de suite, puis une fois par jour ; une panne générale est déjà signalée par news.jsonl
    if ($n2 -ge 3 -and -not $erreur -and (-not $alerte2 -or [DateTimeOffset]$alerte2 -lt [DateTimeOffset]::Now.AddHours(-23.5))) {
        $ligne2 += " [notification $(Prevenir "$n2 échecs de suite. $e2" 'Beyond 2D : le Briefing et le Fil ne se mettent plus à jour')]"
        $alerte2 = $h2
    }
    $succes2 = if ($e2) { if ($avant) { "$($avant.dernier_succes)" } else { '' } } else { $h2 }
    $j2 = [ordered]@{ resultat = $(if ($e2) { 'ECHEC' } else { 'OK' }); dernier_essai = $h2; dernier_succes = $succes2; echecs_de_suite = $n2; derniere_alerte = $alerte2; detail = "$e2" } | ConvertTo-Json
    [IO.File]::WriteAllText($etat2D, $j2, $utf8)
    $l2 = @(if (Test-Path $journal2D) { [IO.File]::ReadAllLines($journal2D) | Select-Object -Skip 1 }) + $ligne2
    [IO.File]::WriteAllLines($journal2D, [string[]](@('heure;resultat;ecrits;octets;tranches;detail') + @($l2 | Select-Object -Last 1000)), $utf8)
    if ($e2) { Write-Host "Beyond 2D, ECHEC : $e2" } else { Write-Host "Beyond 2D, OK : $($i2.ecrits) fichiers écrits, $($i2.effaces) effacés, $($i2.tranches) tranches" }
}

# Un seul passage à la fois : un essai à la main ne croise pas la tâche planifiée
$verrou = New-Object Threading.Mutex($false, 'Local\PulseVisionBeyond')
try { $libre = $verrou.WaitOne(0) } catch [Threading.AbandonedMutexException] { $libre = $true }
if (-not $libre) { Write-Host 'Une mise à jour est déjà en cours, réessaie dans quelques minutes.'; exit 1 }

[void](New-Item -ItemType Directory -Force $Donnees)
$fichierEtat = Join-Path $Donnees 'etat.json'
$journal = Join-Path $Donnees 'journal.csv'
$etat = $null
try { $etat = [IO.File]::ReadAllText($fichierEtat) | ConvertFrom-Json } catch { }
$dernierSucces = if ($etat) { $etat.dernier_succes } else { $null }
$derniereAlerte = if ($etat) { $etat.derniere_alerte } else { $null }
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
# Alerte au 2e échec de suite, puis une fois par jour tant que ça dure
if (-not $erreur) { $derniereAlerte = $null }
elseif ($echecs -ge 2 -and (-not $derniereAlerte -or [DateTimeOffset]$derniereAlerte -lt [DateTimeOffset]::Now.AddHours(-23.5))) {
    $alerte = Prevenir "$echecs échecs de suite. $erreur"
    $derniereAlerte = $heure
    $ligne += " [notification $alerte]"
}
$suivi = @()
try {
    $json = [ordered]@{ resultat = $(if ($erreur) { 'ECHEC' } else { 'OK' }); dernier_essai = $heure; dernier_succes = "$dernierSucces"; echecs_de_suite = $echecs; derniere_alerte = "$derniereAlerte"; detail = "$erreur" } | ConvertTo-Json
    [IO.File]::WriteAllText($fichierEtat, $json, $utf8)
} catch { $suivi += 'etat.json' }
try {
    $lignes = @(if (Test-Path $journal) { [IO.File]::ReadAllLines($journal) | Select-Object -Skip 1 }) + $ligne
    $lignes = @('heure;resultat;nombre;maj;detail') + @($lignes | Select-Object -Last 1000)
    [IO.File]::WriteAllLines($journal, [string[]]$lignes, $utf8)
} catch { $suivi += 'journal.csv' }
if ($suivi) { Write-Host "Suivi non écrit : $($suivi -join ', ') (fichier ouvert ailleurs ?)" }

# Clé refusée : inutile de la présenter une deuxième fois
if ($erreur -notlike 'CLE*') { try { Passer-2D } catch { Write-Host "Beyond 2D : $($_.Exception.Message)" } }

if (-not $erreur) { Write-Host "OK : $($info.nombre) news, préparées à $($info.maj)"; exit 0 }
Write-Host "ECHEC : $erreur"
if ($erreur -like 'CLE*') { exit $codeCle }
exit 1
