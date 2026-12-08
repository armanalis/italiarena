/**
 * The 10 questions of a match: category quotas, no repeats, and the order of
 * preference fresh > seen > last match > both.
 * Run: npx tsx scripts/test-match-playlist.ts
 */
import assert from "node:assert/strict";
import { buildMatchPlaylist, REGULAR_MATCH_QUESTIONS } from "../lib/match";
import type { QuestionCategory } from "../types/database.types";

type Q = { id: string; category: QuestionCategory };

const pool = (category: QuestionCategory, prefix: string, n: number): Q[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, category }));

const categoryCount = (picked: Q[], category: QuestionCategory) =>
  picked.filter((question) => question.category === category).length;

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const full = [
  ...pool("grammar", "g", 6),
  ...pool("vocabulary", "v", 6),
  ...pool("fill-in-the-blank", "f", 6),
  ...pool("idioms", "i", 3),
];

check("10 different questions, 3 + 3 + 3 + 1 by category", () => {
  for (let run = 0; run < 20; run += 1) {
    const picked = buildMatchPlaylist(full, new Set(), new Set());
    assert.equal(picked.length, REGULAR_MATCH_QUESTIONS);
    assert.equal(new Set(picked.map((question) => question.id)).size, REGULAR_MATCH_QUESTIONS);
    assert.equal(categoryCount(picked, "grammar"), 3);
    assert.equal(categoryCount(picked, "vocabulary"), 3);
    assert.equal(categoryCount(picked, "fill-in-the-blank"), 3);
    assert.equal(categoryCount(picked, "idioms"), 1);
  }
});

check("fresh questions first; seen and last-match ones only when nothing else is left", () => {
  // Grammar: 3 fresh, 3 seen. Vocabulary: 3 fresh, 3 from the last match.
  const seen = new Set(["g3", "g4", "g5"]);
  const recent = new Set(["v3", "v4", "v5"]);
  for (let run = 0; run < 20; run += 1) {
    const ids = buildMatchPlaylist(full, recent, seen).map((question) => question.id);
    for (const id of [...seen, ...recent]) {
      assert.ok(!ids.includes(id), `${id} picked while fresh questions were left`);
    }
  }
});

check("a short category is filled from the others, still 10 different questions", () => {
  const noIdioms = full.filter((question) => question.category !== "idioms");
  const picked = buildMatchPlaylist(noIdioms, new Set(), new Set());
  assert.equal(picked.length, REGULAR_MATCH_QUESTIONS);
  assert.equal(new Set(picked.map((question) => question.id)).size, REGULAR_MATCH_QUESTIONS);
});

check("a pool smaller than a match gives every question once", () => {
  const small = pool("grammar", "s", 4);
  const picked = buildMatchPlaylist(small, new Set(), new Set());
  assert.deepEqual(picked.map((question) => question.id).sort(), ["s0", "s1", "s2", "s3"]);
});

console.log(`\n${passed} match playlist checks passed`);
