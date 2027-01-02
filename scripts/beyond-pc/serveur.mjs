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

// Fichiers de Beyond 2D : 3 tranches de 6 h (celle d'il y a 12 h, celle d'avant, celle de maintenant), 2 fichiers de détails chacune
const tranche = (i) => { const d = new Date(Math.floor((Date.now() + 4 * 3600e3) / 216e5) * 216e5 - i * 216e5).toISOString(); return `${d.slice(0, 10)}-${d.slice(11, 13)}`; };
function deux({ version = 1, connus = "", decale = 0, details = 2, mod = (t) => t, tete = {}, max = 99, n = 3, durees = [4, 6, 12, 24, 72, 168] } = {}) {
  const noms = Array.from({ length: n }, (_, i) => tranche(i + decale));
  const f = [], emp = {}; let reste = 0;
  const j = (x) => JSON.stringify(x);
  for (const nom of noms) f.push([`fil-${nom}.json`, j({ format: 1, nom, news: [{ id: "pv-1", titre: "Été « long »", v: version }, { id: "pv-2" }] })]);
  for (const h of durees) f.push([`briefing-${h}.json`, j({ format: 1, heures: h, maj: iso(0), v: version, zones: [{ cle: "une" }], carte: [] })]);
  for (const nom of noms) for (let i = 1; i <= details; i++) {
    const k = `details-${nom}-${i}.json`, v = i === 1 ? version : 1;
    emp[k] = String(v).padStart(16, "a");
    if (connus.includes(`${nom}-${i}:${emp[k]}`)) continue;
    if (f.filter((x) => x[0].startsWith("details")).length >= max) { reste++; continue; }
    f.push([k, j({ format: 1, nom, news: { "pv-1": { resume: "é", v } } })]);
  }
  const t = noms.map((nom) => ({ nom, presse: 1, x: 1, details }));
  return mod([j({ format: 1, maj: iso(0), tranches: t, empreintes: emp, reste, nombre: f.length, ...tete }), ...f.map((x) => x.join("\t"))].join("\n") + "\n");
}
const CAS = {
  ok: {}, v2: { version: 2 }, lots: { version: 3, max: 2 }, moins: { version: 3, details: 1 }, vieilles: { decale: 8 }, tres_vieilles: { decale: 40 },
  coupe: { version: 9, mod: (t) => t.slice(0, -20) }, compte: { version: 9, tete: { nombre: 2 } }, chemin: { version: 9, mod: (t) => t.replace("briefing-6.json\t", "..\\briefing-6.json\t") },
  autre_nom: { version: 9, mod: (t) => t.replace("briefing-6.json\t", "news.json\t") }, manque: { version: 9, mod: (t) => t.replace("briefing-6.json\t", "briefing-24.json\t") },
  illisible: { version: 9, mod: (t) => t.replace('"zones":', '"zones"') }, gros: { version: 9, mod: (t) => t.replace("Été", "x".repeat(960000)) }, vieux: { version: 9, tete: { maj: iso(-7200e3) } },
  calme: { version: 4, mod: (t) => t.replace(/("heures":4,.*?"zones":)\[.*?\]/, "$1[]") }, zones_absentes: { version: 9, mod: (t) => t.replace(/("heures":4,.*?)"zones":/, '$1"autre":') }, vide_24: { version: 9, mod: (t) => t.replace(/("heures":24,.*?"zones":)\[.*?\]/, "$1[]") },
  sans_longs: { version: 5, durees: [4, 6, 12, 24] }, sans_6: { version: 6, durees: [4, 12, 24, 72, 168] },
  jamais_fini: { version: 9, tete: { reste: 3 } },
};
http.createServer((q, r) => {
  const p = q.url;
  const dit = (c, t, h = {}) => { r.writeHead(c, h); r.end(t); };
  if (p === "/vol") { console.log("FUITE DE CLE", q.headers.authorization); return dit(200, fichier()); }
  if (q.headers.authorization !== "Bearer " + CLE) return dit(401, "{}");
  const m = p.match(/^\/2d-(\w+?)(\/fichiers)?(?:\?connus=(.*))?$/);
  if (m && !m[2]) return dit(200, fichier());
  if (m?.[1] === "panne") return dit(503, "{}");
  if (m) return dit(200, deux({ ...CAS[m[1]], connus: m[3] ?? "" }));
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
