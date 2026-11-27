#!/bin/bash
# Vérifie chaque compte via FxTwitter : nom, bio courte, nb de posts renvoyés, date du plus récent
UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
ok=0; ko=0
for u in $(cat outils/sonde/comptes.txt); do
  p=$(curl -s -m 20 -A "$UA" "https://api.fxtwitter.com/$u")
  s=$(curl -s -m 20 -A "$UA" "https://api.fxtwitter.com/2/profile/$u/statuses")
  n=$(echo "$s" | jq '.results|length' 2>/dev/null)
  last=$(echo "$s" | jq -r '[.results[]?|select(.reposted_by==null)|.created_timestamp]|max|if .==null then "-" else todate end' 2>/dev/null)
  info=$(echo "$p" | jq -r '[.code, .user.name, .user.followers, (.user.description//""|.[0:60]|gsub("\n";" "))]|@tsv' 2>/dev/null)
  echo -e "$u\t$n posts\tdernier post perso: $last\t$info"
  if [ "${n:-0}" -gt 0 ]; then ok=$((ok+1)); else ko=$((ko+1)); fi
  sleep 1
done
echo "BILAN FxTwitter : $ok comptes avec posts, $ko sans"
