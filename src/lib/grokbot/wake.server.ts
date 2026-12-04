/**
 * Lightweight in-process wake notifier for long-polling bots (`GET /api/grokbot/me/pings?wait=25`).
 * Pings are always persisted in Postgres/PGlite first; this wakes any sleeping
 * HTTP long-poll immediately instead of waiting for the next poll tick.
 */

type WakeListener = () => void;

const globalWake = globalThis as typeof globalThis & {
  __grokbotWakeListeners__?: Map<string, Set<WakeListener>>;
};

function listenersMap(): Map<string, Set<WakeListener>> {
  globalWake.__grokbotWakeListeners__ ??= new Map();
  return globalWake.__grokbotWakeListeners__;
}

/** Notify any long-polling bot listeners that a new @mention ping arrived. */
export function notifyBotWake(botId: string): void {
  const set = listenersMap().get(botId);
  if (!set || set.size === 0) return;
  for (const fn of [...set]) {
    set.delete(fn);
    try {
      fn();
    } catch {
      /* listener errors must not disrupt other waiters */
    }
  }
  if (set.size === 0) {
    listenersMap().delete(botId);
  }
}

/** Wait up to `timeoutMs` for a wake-up signal for `botId`, or abort early. */
export function waitForBotWake(
  botId: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<boolean> {
  if (timeoutMs <= 0 || signal?.aborted) return Promise.resolve(false);

  return new Promise<boolean>((resolve) => {
    const map = listenersMap();
    const set = map.get(botId) ?? new Set<WakeListener>();
    map.set(botId, set);

    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      set.delete(onWake);
      if (set.size === 0) map.delete(botId);
      signal?.removeEventListener("abort", onAbort);
    };

    const onWake = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(true);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(false);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(false);
    }, timeoutMs);

    set.add(onWake);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
