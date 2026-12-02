type Listener = () => void;

let serverOffsetMs = 0;
const listeners = new Set<Listener>();

export function observeServerTime(
  serverTimeMs: number,
  requestStartedAt: number,
  responseReceivedAt: number,
): void {
  const midpoint = requestStartedAt + (responseReceivedAt - requestStartedAt) / 2;
  serverOffsetMs = serverTimeMs - midpoint;
  for (const listener of listeners) listener();
}

export function getServerNow(): number {
  return Date.now() + serverOffsetMs;
}

export function subscribeToServerClock(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
