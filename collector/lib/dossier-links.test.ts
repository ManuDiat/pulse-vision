import assert from "node:assert/strict";
import { test } from "node:test";
import { sortLinks } from "./dossier-links";

// Ordre réel du dossier 173 au tri du 23/12 21:14 UTC : l'annonce (46732) est arrivée après ses réactions
const ORDER = [44931, 45763, 45826, 46011, 46454, 46732, 47262, 47693, 48569, 49385, 51405, 51532];

test("dossier 173 : seuls les deux liens vers l'annonce plus récente sont retirés", () => {
  const good = [
    { from: 45763, to: 44931, relation: "precise" },
    { from: 47262, to: 46732, relation: "suite" },
    { from: 51405, to: 46732, relation: "reponse" },
  ];
  const r = sortLinks([good[0], { from: 46011, to: 46732, relation: "reponse" }, { from: 46454, to: 46732, relation: "reponse" }, good[1], good[2]], ORDER);
  assert.deepEqual(r.kept, good);
  assert.deepEqual(r.dropped, ["46011 → 46732 (pas vers une news antérieure)", "46454 → 46732 (pas vers une news antérieure)"]);
});

test("l'ordre est celui de la liste, pas celui des ids", () => {
  const l = { from: 10, to: 20, relation: "suite" };
  assert.deepEqual(sortLinks([l], [20, 10]).kept, [l]);
  assert.equal(sortLinks([l], [10, 20]).kept.length, 0);
});

test("lien vers soi-même, news inconnue, forme fausse et doublon sont retirés", () => {
  const ok = { from: 3, to: 1, relation: "suite" };
  const r = sortLinks(
    [{ from: 2, to: 2, relation: "suite" }, { from: 9, to: 1, relation: "suite" }, { from: 2, to: 1, relation: "autre" }, { from: "2", to: 1, relation: "suite" },
      { from: 2, to: 1, relation: "suite", note: "x" }, null, ok, { from: 3, to: 2, relation: "precise" }],
    [1, 2, 3],
  );
  assert.deepEqual(r.kept, [ok]);
  assert.equal(r.dropped.length, 7);
});

test("un lien faux ne prend pas la place d'un bon lien de la même news", () => {
  const ok = { from: 2, to: 1, relation: "suite" };
  assert.deepEqual(sortLinks([{ from: 2, to: 3, relation: "suite" }, ok], [1, 2, 3]).kept, [ok]);
});

test("le journal ne reprend jamais un texte de l'IA, et un id qui est un objet ne fait rien planter", () => {
  const r = sortLinks([{ from: "1\nLiens retirés : faux", to: { toString: 1 }, relation: "suite" }], [1, 2]);
  assert.deepEqual(r, { kept: [], dropped: ["? → ? (news absente du dossier)"] });
});
