# News de Pulse Vision dans Beyond : mise à jour sur le PC

Une fois par heure (minute 34), sans IA, `mettre-a-jour.ps1` lit `/api/beyond` et remplace `news.jsonl`.
Au moindre défaut, l'ancien fichier reste en place.

Ensuite, et à part, il demande à `/api/beyond/fichiers` le Briefing, le Fil et la carte à ronds de Beyond 2D, et les range dans
`beyond-2d\`, à côté de `news.jsonl` (format : briefing-et-fil.md d'Atlas). Un échec là ne change rien à `news.jsonl`.
Tranches gardées 8 jours ; seuls les fichiers créés par le programme (liste dans `donnees\beyond-2d.json`) sont effacés.

- Installé dans `D:\pulse-vision\outils\beyond\` ; `installer.ps1` se lance par Emmanuel lui-même, car il demande la clé.
- Changer la clé : `installer.ps1 -NouvelleCle`. Tout retirer : `installer.ps1 -Desinstaller`.
- Suivi, dans `donnees\` : `etat.json` (dernier essai, dernier succès, échecs de suite) et `journal.csv`.
- Suivi de Beyond 2D : `etat-2d.json` et `journal-2d.csv`, notification au 3e échec de suite.
- Notification Windows au 2e échec de suite, puis une fois par jour tant que ça dure.
- Le Planificateur de tâches affiche toujours « réussi » (0x0), même en échec, à cause du lancement sans fenêtre : se fier à `etat.json`.
- `donnees\cle-*.txt` ne se lisent jamais par une IA et ne se copient nulle part.
- Essais : `node serveur.mjs`, puis `essais.ps1 -Dossier <dossier jetable>`.

Les fichiers `.ps1` doivent garder leur marque UTF-8 (BOM), sinon Windows PowerShell 5.1 abîme les accents.
