import assert from "node:assert/strict";
import { mapWithConcurrency } from "../lib/map-with-concurrency";
import { parseQuestionAuditArgs as parse } from "../lib/question-audit-args";

assert.deepEqual(parse(["--all"]), {
  level: null, limit: null, concurrency: 2, delayMs: 250,
  skipAi: false, resume: false, quarantineFails: false,
});
assert.deepEqual(parse([
  "--level", "A1-A2", "--limit", "7", "--concurrency", "3", "--delay-ms", "0",
  "--mechanical-only", "--resume", "--quarantine-fails",
]), {
  level: "A1-A2", limit: 7, concurrency: 3, delayMs: 0,
  skipAi: true, resume: true, quarantineFails: true,
});

assert.throws(() => parse([]), /--level/);
assert.throws(() => parse(["--level", "B3"]), /--level/);
assert.throws(() => parse(["--all", "--limt", "5"]), /--limt/);
for (const flag of ["--level", "--limit", "--concurrency", "--delay-ms"]) {
  assert.throws(() => parse(["--all", flag]), new RegExp(flag));
  assert.throws(() => parse(["--all", flag, "--resume"]), new RegExp(flag));
}
for (const flag of ["--limit", "--concurrency", "--delay-ms"]) {
  for (const value of ["", " ", "-1", "abc", "NaN", "Infinity", "1e999"]) {
    assert.throws(() => parse(["--all", `${flag}=${value}`]), new RegExp(flag));
  }
}
for (const flag of ["--limit", "--concurrency"]) {
  for (const value of ["0", "1.5", "9007199254740992"]) {
    assert.throws(() => parse(["--all", flag, value]), new RegExp(flag));
  }
}
assert.throws(() => parse(["--all", "--delay-ms", "2147483648"]), /--delay-ms/);

async function testWorkers() {
  let active = 0;
  let peak = 0;
  const results = await mapWithConcurrency([3, 1, 2, 4], 2, async (n) => {
    active++;
    peak = Math.max(peak, active);
    for (let i = 0; i < n; i++) await Promise.resolve();
    active--;
    return n * 2;
  });
  assert.equal(peak, 2);
  assert.deepEqual(results, [6, 2, 4, 8]);
  assert.deepEqual(await mapWithConcurrency([], 1, async () => assert.fail()), []);
  await assert.rejects(mapWithConcurrency([1], 1, async () => {
    throw new Error("worker failed");
  }), /worker failed/);
}

testWorkers().then(() => console.log("Question audit options and workers passed."));
