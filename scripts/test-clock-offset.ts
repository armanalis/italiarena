/**
 * The offset between this device's clock and the database clock. When the
 * first samples fail (a network blip at match start) it asks again instead of
 * guessing 0, which would put a wrong phone clock onto the round timer.
 * Run: npx tsx scripts/test-clock-offset.ts
 */
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { estimateClockOffsetMs } from "../lib/match-sync-client";

/** A database whose clock runs `aheadMs` ahead of this one; its first `failures` calls fail. */
function fakeDatabase(aheadMs: number, failures: number) {
  let calls = 0;
  const supabase = {
    rpc: async () => {
      calls += 1;
      return calls <= failures
        ? { data: null, error: { message: "fetch failed" } }
        : { data: Date.now() + aheadMs, error: null };
    },
  } as unknown as SupabaseClient;
  return { supabase, calls: () => calls };
}

async function main() {
  const healthy = fakeDatabase(30_000, 0);
  const offset = await estimateClockOffsetMs(healthy.supabase);
  assert.ok(Math.abs(offset - 30_000) < 100, `offset ${offset}`);
  assert.equal(healthy.calls(), 3);
  console.log("ok - a working network: 3 samples, the right offset");

  const logError = console.error;
  console.error = () => {}; // the 3 failed samples log on purpose
  const blip = fakeDatabase(30_000, 3);
  const afterBlip = await estimateClockOffsetMs(blip.supabase).finally(() => {
    console.error = logError;
  });
  assert.ok(Math.abs(afterBlip - 30_000) < 100, `offset ${afterBlip}, a guessed 0 would be wrong`);
  assert.equal(blip.calls(), 4);
  console.log("ok - all 3 samples fail: it asks again and gets the right offset");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
