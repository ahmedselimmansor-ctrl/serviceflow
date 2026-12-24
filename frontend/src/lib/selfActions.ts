/**
 * Tiny in-memory registry used to avoid duplicate toasts for actions initiated
 * from this tab. When a mutation starts we mark the request+action; if the
 * matching WebSocket event arrives shortly after, the socket layer skips its
 * toast and lets the mutation's onSuccess show the single confirmation.
 */
const TTL_MS = 6000;
const marks = new Map<string, number>();

const keyFor = (action: string, requestId: string) => `${action}:${requestId}`;

function prune(now: number): void {
  for (const [key, timestamp] of marks) {
    if (now - timestamp > TTL_MS) marks.delete(key);
  }
}

export function markSelfAction(action: 'assigned' | 'completed' | 'cancelled', requestId: string): void {
  const now = Date.now();
  if (marks.size > 40) prune(now);
  marks.set(keyFor(action, requestId), now);
}

export function consumeSelfAction(
  action: 'assigned' | 'completed' | 'cancelled',
  requestId: string,
): boolean {
  const key = keyFor(action, requestId);
  const timestamp = marks.get(key);
  if (timestamp === undefined) return false;
  marks.delete(key);
  return Date.now() - timestamp <= TTL_MS;
}
