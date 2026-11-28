// Vérifie depuis le PC les flux RSS et les comptes X candidats (Node 18+, sans dépendance).
// Usage : node outils/verif-etrangeres/verif.mjs (lancé par GitHub Actions)  → écrit sites-verifies.csv et x-verifies.csv à côté.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const dir = dirname(fileURLToPath(import.meta.url));
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";
const AI1 = /\b(ai|a\.i\.|ia|ki|artificial intelligence|künstliche|inteligencia artificial|intelig[eê]ncia artificial|intelligenza artificiale|openai|chatgpt|gpt|gemini|claude|anthropic|llm|nvidia|mistral|deepmind|copilot|grok|xai|llama|deepseek|qwen|kimi|agent|robot|roboter|robô|humano|нейросет|ии)/i;
const AI2 = /(^|[^A-Za-z])AI([^A-Za-z]|$)|人工知能|生成AI|機械学習|ロボット|人工智能|大模型|模型|机器人|機器人|智能体|具身|算力|인공지능|로봇|생성형|에이전트|LLM|GPT/;
const AI = { test: (s) => AI1.test(s) || AI2.test(s) };

function parseCsv(t) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f.replace(/\r$/, "")); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [h, ...r] = rows.filter((x) => x.length > 1);
  return { h, r: r.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i] ?? ""]))) };
}
const esc = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const toCsv = (h, rows) => [h.join(","), ...rows.map((r) => h.map((k) => esc(r[k])).join(","))].join("\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, ms = 20000, ua = UA) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, { headers: { "user-agent": ua, accept: "*/*" }, signal: ac.signal, redirect: "follow" }); return { status: r.status, text: await r.text() }; }
  catch (e) { return { status: 0, text: String(e.message || e) }; } finally { clearTimeout(t); }
}
const strip = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').trim();

async function checkFeed(row) {
  const url = row.flux_url; if (!url) return { ...row, v_statut: "pas d'url" };
  // Même user-agent que le collecteur d'abord (certains sites refusent les navigateurs depuis GitHub), navigateur ensuite.
  let { status, text } = await get(url, 20000, "Mozilla/5.0 (compatible; PulseVision/0.2; +https://github.com/ManuDiat/pulse-vision)");
  if (status !== 200) ({ status, text } = await get(url));
  if (status !== 200) return { ...row, v_statut: `http ${status}` };
  const items = text.match(/<(item|entry)[\s>][\s\S]*?<\/(item|entry)>/g) || [];
  if (!items.length) return { ...row, v_statut: /<rss|<feed/i.test(text) ? "flux vide" : "pas un flux" };
  const its = items.map((x) => {
    const title = strip((x.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1] || "");
    const d = (x.match(/<(pubDate|published|updated|dc:date)[^>]*>([\s\S]*?)<\/\1>/) || [])[2];
    return { title, date: d ? new Date(strip(d)) : null };
  });
  const last30 = its.slice(0, 30); const ia = last30.filter((x) => AI.test(x.title)).length;
  const dates = its.map((x) => x.date).filter((d) => d && !isNaN(d)).sort((a, b) => b - a);
  let perDay = "";
  if (dates.length >= 2) { const span = (dates[0] - dates[dates.length - 1]) / 864e5; if (span > 0) perDay = ((its.length / Math.max(span, 0.04)) * (ia / Math.max(last30.length, 1))).toFixed(1); }
  return { ...row, v_statut: "ok", v_items: its.length, v_ia_sur_30: `${ia}/${last30.length}`, v_ia_par_jour: perDay, v_dernier: dates[0] ? dates[0].toISOString().slice(0, 10) : "", v_exemples: last30.filter((x) => AI.test(x.title)).slice(0, 3).map((x) => x.title).join(" | ") };
}

async function checkX(row) {
  const p = row.pseudo; let res;
  for (let k = 0; k < 3; k++) { res = await get(`https://api.fxtwitter.com/2/profile/${encodeURIComponent(p)}/statuses`); if (res.status === 200) break; await sleep(3000); }
  let prof = await get(`https://api.fxtwitter.com/${encodeURIComponent(p)}`);
  let followers = "";
  try { const j = JSON.parse(prof.text); followers = j.user?.followers ?? ""; } catch {}
  if (res.status !== 200) return { ...row, v_statut: `http ${res.status}`, v_abonnes: followers };
  let posts = [];
  try { const j = JSON.parse(res.text); posts = j.results || j.statuses || j.tweets || []; } catch { return { ...row, v_statut: "réponse illisible", v_abonnes: followers }; }
  const own = posts.filter((s) => !s.reposted_by && (s.author?.screen_name || "").toLowerCase() === p.toLowerCase());
  const use = own.length ? own : posts;
  const views = use.map((s) => s.views ?? 0).filter((v) => v > 0).sort((a, b) => a - b);
  const med = views.length ? views[Math.floor(views.length / 2)] : "";
  const max = views.length ? views[views.length - 1] : "";
  const ia = use.filter((s) => AI.test(s.text || "")).length;
  const ts = use.map((s) => (s.created_timestamp ? s.created_timestamp * 1000 : Date.parse(s.created_at))).filter(Boolean).sort((a, b) => b - a);
  const perWeek = ts.length >= 2 ? (use.length / Math.max((ts[0] - ts[ts.length - 1]) / 6048e5, 0.02)).toFixed(1) : "";
  return { ...row, v_statut: "ok", v_abonnes: followers, v_posts: use.length, v_vues_mediane: med, v_vues_max: max, v_part_ia: use.length ? Math.round((100 * ia) / use.length) + "%" : "", v_posts_semaine: perWeek, v_dernier: ts[0] ? new Date(ts[0]).toISOString().slice(0, 10) : "" };
}

async function pool(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); process.stdout.write("."); } })); return out; }

const s = parseCsv(readFileSync(join(dir, "candidats-sites.csv"), "utf8"));
const sOut = await pool(s.r, 8, checkFeed);
writeFileSync(join(dir, "sites-verifies.csv"), toCsv([...s.h, "v_statut", "v_items", "v_ia_sur_30", "v_ia_par_jour", "v_dernier", "v_exemples"], sOut));
console.log("\nsites :", sOut.filter((x) => x.v_statut === "ok").length, "ok /", sOut.length);
const x = parseCsv(readFileSync(join(dir, "candidats-x.csv"), "utf8"));
const xOut = await pool(x.r, 2, async (r) => { const o = await checkX(r); await sleep(1200); return o; });
writeFileSync(join(dir, "x-verifies.csv"), toCsv([...x.h, "v_statut", "v_abonnes", "v_posts", "v_vues_mediane", "v_vues_max", "v_part_ia", "v_posts_semaine", "v_dernier"], xOut));
console.log("\nX :", xOut.filter((x) => x.v_statut === "ok").length, "ok /", xOut.length);
console.log("=====SITES=====\n" + readFileSync(join(dir, "sites-verifies.csv"), "utf8") + "\n=====X=====\n" + readFileSync(join(dir, "x-verifies.csv"), "utf8") + "\n=====FIN=====");
