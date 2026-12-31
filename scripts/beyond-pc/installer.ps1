# Installe la mise à jour des news de Beyond, une fois par heure. À lancer par Emmanuel lui-même : aucune IA ne voit la clé.
# La clé est chiffrée par Windows : seul son compte, sur ce PC, peut la relire.
param([switch]$NouvelleCle, [switch]$Desinstaller)
$ErrorActionPreference = 'Stop'
$tache = 'Pulse Vision - news pour Beyond'
$programme = Join-Path $PSScriptRoot 'mettre-a-jour.ps1'
$donnees = Join-Path $PSScriptRoot 'donnees'
$fichierCle = Join-Path $donnees 'cle-chiffree.txt'

$fichierNouvelle = Join-Path $donnees 'cle-nouvelle.txt'

if ($Desinstaller) {
    if (Get-ScheduledTask -TaskName $tache -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $tache -Confirm:$false }
    foreach ($f in $fichierCle, $fichierNouvelle) { if (Test-Path $f) { Remove-Item $f } }
    Write-Host 'Tâche et clé retirées. Le dernier news.jsonl reste en place.'
    exit 0
}

# Copie sans trace : Windows ne garde pas la clé dans l'historique (Win+V) et ne l'envoie pas à ses autres appareils
function Copier-SansTrace([string]$texte) {
    Add-Type -AssemblyName System.Windows.Forms
    $o = New-Object Windows.Forms.DataObject
    $o.SetText($texte)
    foreach ($format in 'ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard') {
        $o.SetData($format, (New-Object IO.MemoryStream(, (New-Object byte[] 4))))
    }
    [Windows.Forms.Clipboard]::SetDataObject($o, $true)
}

[void](New-Item -ItemType Directory -Force $donnees)
# La nouvelle clé reste à part jusqu'à une lecture réussie : l'ancienne continue de servir en attendant
if ($NouvelleCle -or -not ((Test-Path $fichierCle) -or (Test-Path $fichierNouvelle))) {
    Write-Host ''
    Write-Host '1 = créer une clé maintenant (recommandé)'
    Write-Host '2 = j''ai déjà une clé, je vais la coller ici'
    do { $choix = (Read-Host 'Tape 1 ou 2, puis Entrée').Trim() } until ($choix -in '1', '2')
    if ($choix -eq '1') {
        $o = New-Object byte[] 32
        $g = [Security.Cryptography.RandomNumberGenerator]::Create()
        $g.GetBytes($o); $g.Dispose()
        $cle = -join ($o | ForEach-Object { $_.ToString('x2') })
        $s = New-Object Security.SecureString
        foreach ($x in $cle.ToCharArray()) { $s.AppendChar($x) }
        [IO.File]::WriteAllText($fichierNouvelle, (ConvertFrom-SecureString $s))
        try {
            Copier-SansTrace $cle
            $cle = $null
            Write-Host ''
            Write-Host 'Clé créée et copiée (elle ne s''affiche pas). Dans Vercel :'
            Write-Host '  - colle-la dans la valeur de BEYOND_READ_KEY, puis Save'
            Write-Host '  - redéploie, et attends que le déploiement soit Ready'
            [void](Read-Host 'Ensuite seulement, appuie sur Entrée ici')
        } finally { [Windows.Forms.Clipboard]::Clear() }
    } else {
        $s = Read-Host 'Colle la clé (des étoiles s''affichent), puis Entrée' -AsSecureString
        if ($s.Length -lt 32 -or $s.Length -gt 200) { Write-Host 'Ce n''est pas la clé : il faut 32 signes au moins. Relance la commande.'; exit 1 }
        [IO.File]::WriteAllText($fichierNouvelle, (ConvertFrom-SecureString $s))
    }
}

$nom = if (Test-Path $fichierNouvelle) { 'cle-nouvelle.txt' } else { 'cle-chiffree.txt' }
while ($true) {
    Write-Host ''
    Write-Host 'Essai de lecture...'
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $programme -NomCle $nom -AttenteReprise 5 -SansNotification
    if ($LASTEXITCODE -eq 0) { break }
    if ($LASTEXITCODE -eq 3) { Write-Host 'Vérifie BEYOND_READ_KEY dans Vercel et que le redéploiement est fini.' }
    if ((Read-Host 'Entrée pour réessayer, ou q pour arrêter').Trim() -eq 'q') {
        Write-Host 'Rien n''a changé. Relance la même commande plus tard : la clé en attente est gardée.'
        Write-Host 'Pour repartir avec une autre clé, ajoute -NouvelleCle à la fin.'
        exit 1
    }
}
if ($nom -eq 'cle-nouvelle.txt') { Move-Item -Force $fichierNouvelle $fichierCle }

# Minute 34 : après le tri (minute 14, une dizaine de minutes) et avant la collecte suivante (minute 39)
$maintenant = Get-Date
$debut = $maintenant.Date.AddHours($maintenant.Hour).AddMinutes(34)
if ($debut -le $maintenant) { $debut = $debut.AddHours(1) }
# conhost --headless : aucune fenêtre ne s'ouvre à l'écran
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$programme`""
$declencheur = New-ScheduledTaskTrigger -Once -At $debut -RepetitionInterval (New-TimeSpan -Hours 1)
$reglages = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$moi = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
[void](Register-ScheduledTask -TaskName $tache -Action $action -Trigger $declencheur -Settings $reglages -Principal $moi -Force)
Write-Host ''
Write-Host "C'est installé. Prochaine mise à jour à $($debut.ToString('HH:mm')), puis toutes les heures quand le PC est allumé."
