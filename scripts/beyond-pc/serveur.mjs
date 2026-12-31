// Faux site pour les essais : la réponse dépend du chemin demandé. Aucune vraie clé.
import http from "node:http";
const CLE = "0".repeat(40);
const iso = (ms) => new Date(Date.now() + 4 * 3600e3 + ms).toISOString().slice(0, 19) + "+04:00";
function fichier({ n = 3, annonce = n, maj = 0, mod = {} } = {}) {
  const l = [{ format: 1, maj: iso(maj), nombre: annonce }];
  for (let i = 0; i < n; i++) l.push({ id: "pv-" + i, titre: "Actualité d'été n° " + i, resume: "Résumé « é »", categorie: "ia", importance: "notable", source: "Essai", sources: 1, popularite: 50, pertinence: 60, zone: "une", rang: i + 1, date: iso(-3600e3 * (i + 1)), adresse: "https://exemple.fr/" + i, image: "ia-1.jpg", ...mod });
  return l.map((x) => JSON.stringify(x)).join("\n") + "\n";
}
let coup = 0;
http.createServer((q, r) => {
  const p = q.url;
  const dit = (c, t, h = {}) => { r.writeHead(c, h); r.end(t); };
  if (p === "/vol") { console.log("FUITE DE CLE", q.headers.authorization); return dit(200, fichier()); }
  if (q.headers.authorization !== "Bearer " + CLE) return dit(401, "{}");
  if (p === "/ok") return dit(200, fichier());
  if (p === "/503") return dit(503, "{}");
  if (p === "/reprise") return ++coup % 2 ? dit(503, "{}") : dit(200, fichier());
  if (p === "/compte") return dit(200, fichier({ annonce: 5 }));
  if (p === "/coupe") return dit(200, fichier().slice(0, -30));
  if (p === "/coupure") { const f = Buffer.from(fichier()); r.writeHead(200, { "content-length": f.length }); r.write(f.subarray(0, 200)); return setTimeout(() => r.destroy(), 100); }
  if (p === "/vide") return dit(200, fichier({ n: 0 }));
  if (p === "/html") return dit(200, "<html>connexion</html>\n");
  if (p === "/vieux") return dit(200, fichier({ maj: -7200e3, mod: { date: iso(-10800e3) } }));
  if (p === "/titre") return dit(200, fichier({ mod: { titre: "x".repeat(1001) } }));
  if (p === "/titre-long") return dit(200, fichier({ mod: { titre: "x".repeat(500) } }));
  if (p === "/http") return dit(200, fichier({ mod: { adresse: "http://exemple.fr" } }));
  if (p === "/vrai") return dit(200, fichier({ annonce: true }));
  if (p === "/vrai-format") return dit(200, fichier().replace('"format":1', '"format":true'));
  if (p === "/nombre") return dit(200, fichier({ mod: { titre: 12 } }));
  if (p === "/adresse") return dit(200, fichier({ mod: { adresse: "https://" } }));
  if (p === "/gros") return dit(200, "x".repeat(2e6));
  if (p === "/renvoi") return dit(302, "", { location: "/vol" });
  dit(404, "");
}).listen(4998, "127.0.0.1", () => console.log("pret"));
