import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewStats } from "../ai/review-stats";

test("reviewStats range les reprises Sonnet par motif et compte les écarts", () => {
  const st = reviewStats([
    { h: { fit: 2, value: 2, hide: null, category: "llm" }, s: { fit: 2, value: 2, hide: null, category: "llm" } },
    { h: { fit: 2, value: 1, category: "llm" }, s: { fit: 1, value: 1, category: "llm" } },
    { h: { fit: 3, value: 3, category: "llm" }, s: { fit: 3, value: 2, category: "recherche" } },
    { h: { fit: 0, value: 0, hide: "promo" }, s: { fit: 1, value: 0, hide: null } },
  ]);
  assert.equal(st.fit2_n, 2);
  assert.equal(st.fit2_inchange, 1);
  assert.equal(st.fit2_fit_baisse, 1);
  assert.equal(st.fit2_sort_des_importantes, 1);
  assert.equal(st.fit3_value_change, 1);
  assert.equal(st.fit3_categorie_change, 1);
  assert.equal(st.fit3_inchange, undefined);
  assert.equal(st.promo_masquage_change, 1);
  assert.equal(st.promo_fit_monte, 1);
});
