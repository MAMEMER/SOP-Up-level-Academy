// Client siblings can mount together. Share only the pending read, never a
// settled response (later refreshes, including after a save, must hit the API).
export function sharePending<Args extends (string | undefined)[], T>(read: (...args: Args) => Promise<T>) {
  const pending = new Map<string, Promise<T>>();
  return (...args: Args) => {
    const key = JSON.stringify(args);
    const existing = pending.get(key);
    if (existing) return existing;
    const request = read(...args).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  };
}
