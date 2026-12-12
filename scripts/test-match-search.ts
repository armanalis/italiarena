/**
 * Search timeout owns the in-flight poll: cancelled vs already-active vs failure.
 * Run: node --import tsx scripts/test-match-search.ts
 */
import assert from "node:assert/strict";
import {
  SEARCH_ERROR,
  createMatchSearch,
  type CancelResult,
  type SearchResult,
} from "../lib/match-search";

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
  await check("waits for an in-flight create before cancelling, then reports cancelled", async () => {
    let resolveSearch!: (value: SearchResult) => void;
    const search = createMatchSearch(
      () => new Promise((resolve) => {
        resolveSearch = resolve;
      }),
      async (id) => ({ success: true, status: "cancelled", sessionId: id })
    );
    const poll = search.poll();
    const finish = search.finish();
    resolveSearch({ success: true, data: { sessionId: "s1", status: "waiting" } });
    assert.equal(await poll, undefined, "finish already owns the response");
    assert.deepEqual(await finish, { success: true, status: "cancelled", sessionId: "s1" });
  });
  
  await check("a join that lands during the last poll wins over cancel", async () => {
    let resolveSearch!: (value: SearchResult) => void;
    const search = createMatchSearch(
      () => new Promise((resolve) => {
        resolveSearch = resolve;
      }),
      async () => {
        assert.fail("must not cancel an already-active match");
      }
    );
    const poll = search.poll();
    const finish = search.finish();
    resolveSearch({ success: true, data: { sessionId: "s2", status: "active" } });
    assert.deepEqual(await finish, { success: true, status: "active", sessionId: "s2" });
    assert.equal(await poll, undefined);
  });
  
  await check("cancel that discovers active reports active", async () => {
    const search = createMatchSearch(
      async () => ({ success: true, data: { sessionId: "s3", status: "waiting" } }),
      async (id) => ({ success: true, status: "active", sessionId: id })
    );
    assert.deepEqual(await search.poll(), {
      success: true,
      data: { sessionId: "s3", status: "waiting" },
    });
    assert.deepEqual(await search.finish(), {
      success: true,
      status: "active",
      sessionId: "s3",
    });
  });
  
  await check("a failed poll is not treated as a clean cancel", async () => {
    const seeded = createMatchSearch(
      async (id) =>
        id
          ? ({ success: false, error: SEARCH_ERROR } satisfies SearchResult)
          : ({ success: true, data: { sessionId: "s4", status: "waiting" } } satisfies SearchResult),
      async (id) => ({ success: true, status: "cancelled", sessionId: id } satisfies CancelResult)
    );
    await seeded.poll();
    await seeded.poll();
    assert.deepEqual(await seeded.finish(), { success: false, error: SEARCH_ERROR });
  });
  
  await check("no session and no failure is still a clear error", async () => {
    const search = createMatchSearch(
      async () => {
        throw new Error("network");
      },
      async () => assert.fail("nothing to cancel")
    );
    assert.deepEqual(await search.poll(), { success: false, error: SEARCH_ERROR });
    assert.deepEqual(await search.finish(), { success: false, error: SEARCH_ERROR });
  });
  
  console.log(`ok - ${passed} match-search checks`);
}

void main();
