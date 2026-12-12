type Failure = { success: false; error: string };
export type SearchResult =
  | { success: true; data: { sessionId: string; status: "waiting" | "active" } }
  | Failure;
export type CancelResult =
  | { success: true; status: "cancelled" | "active"; sessionId: string }
  | Failure;

export const SEARCH_ERROR = "Could not reach the game. Try again.";
const failed: Failure = { success: false, error: SEARCH_ERROR };

/** Polling and realtime share one request. Closing the search takes ownership
 * of its last response, including a lobby created after the timer ran out. */
export function createMatchSearch(
  search: (id: string | null) => Promise<SearchResult>,
  cancel: (id: string) => Promise<CancelResult>
) {
  let sessionId: string | null = null;
  let last: SearchResult | undefined;
  let inFlight: Promise<void> | undefined;
  let closing: Promise<CancelResult> | undefined;

  async function poll(): Promise<SearchResult | undefined> {
    if (closing) return;
    if (inFlight) {
      await inFlight;
      return closing ? undefined : last;
    }
    if (last?.success && last.data.status === "active") return last;

    inFlight = search(sessionId)
      .catch(() => failed)
      .then((result) => {
        last = result;
        if (result.success) sessionId = result.data.sessionId;
      });
    await inFlight;
    inFlight = undefined;
    return closing ? undefined : last;
  }

  async function settle(): Promise<CancelResult> {
    await inFlight;
    if (!sessionId) return last && !last.success ? last : failed;
    if (last?.success && last.data.status === "active") {
      return { success: true, status: "active", sessionId };
    }
    const result = await cancel(sessionId).catch(() => failed);
    // A join beats the timeout, even if the last poll failed. A failed poll
    // still isn't evidence of an empty queue just because cleanup succeeded.
    if (result.success && result.status === "cancelled" && last && !last.success) {
      return last;
    }
    return result;
  }

  return { poll, finish: () => (closing ??= settle()) };
}
