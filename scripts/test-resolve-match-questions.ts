/**
 * Ordered playlist reads: retries, no silent gaps, clear failure.
 * Run: node --import tsx scripts/test-resolve-match-questions.ts
 */
import assert from "node:assert/strict";
import {
  resolveMatchPlaylist,
  resolveQuestionsByIds,
  retryMatchRead,
} from "../lib/resolve-match-questions";
import type { PublicQuestion } from "../types/database.types";

function question(id: string): PublicQuestion {
  return {
    id,
    language: "Italian",
    level: "A1",
    category: "grammar",
    question_text: id,
    option_a: "a",
    option_b: "b",
    option_c: "c",
    option_d: "d",
    random_float: 0.5,
  };
}

function client(handlers: {
  active?: (ids: string[]) => { data: PublicQuestion[] | null; error: { message: string } | null };
  flagged?: (ids: string[]) => { data: PublicQuestion[] | null; error: { message: string } | null };
}) {
  return {
    from(table: string) {
      return {
        select() {
          return {
            in(_column: string, ids: string[]) {
              if (table === "questions_active") {
                return handlers.active?.(ids) ?? { data: ids.map(question), error: null };
              }
              return handlers.flagged?.(ids) ?? { data: [], error: null };
            },
          };
        },
      };
    },
  } as never;
}

let passed = 0;
function check(name: string, fn: () => Promise<void> | void) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`ok - ${name}`);
    });
}

async function main() {
  await check("retryMatchRead retries null then succeeds", async () => {
    let attempts = 0;
    const value = await retryMatchRead(async () => {
      attempts += 1;
      return attempts === 3 ? "ok" : null;
    });
    assert.equal(value, "ok");
    assert.equal(attempts, 3);
  });
  
  await check("resolveQuestionsByIds keeps playlist order and never returns a subset", async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `q${i}`);
    let calls = 0;
    const byId = await resolveQuestionsByIds(
      client({
        active: (requested) => {
          calls += 1;
          if (calls === 1) {
            return { data: requested.slice(1).map(question), error: null };
          }
          return { data: requested.map(question), error: null };
        },
      }),
      ids
    );
    assert.equal(calls, 2);
    assert.equal(byId.size, ids.length);
    assert.deepEqual(ids.map((id) => byId.get(id)?.id), ids);
  });
  
  await check("a failed read returns an empty map instead of shifting rounds", async () => {
    const byId = await resolveQuestionsByIds(
      client({
        active: () => ({ data: null, error: { message: "down" } }),
      }),
      ["a", "b"]
    );
    assert.equal(byId.size, 0);
  });
  
  await check("resolveMatchPlaylist rejects short or gapped playlists", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => `q${i}`);
    const playlist = await resolveMatchPlaylist(client({}), { questionIds: ten });
    assert.deepEqual(playlist?.map((q) => q.id), ten);
  
    assert.equal(await resolveMatchPlaylist(client({}), { questionIds: ten.slice(0, 9) }), null);
    assert.equal(
      await resolveMatchPlaylist(
        client({
          active: (ids) => ({ data: ids.slice(0, 9).map(question), error: null }),
        }),
        ten
      ),
      null
    );
  });
  
  console.log(`ok - ${passed} resolve-match-questions checks`);
}

void main();
