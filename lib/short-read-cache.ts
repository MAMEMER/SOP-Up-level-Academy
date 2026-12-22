const CACHE_TTL_MS = 30_000;

// Only for shared, unfiltered inputs. A cleared in-flight read cannot repopulate the cache.
export function shortReadCache<T>(load: () => Promise<T>, reusable: (value: T) => boolean = () => true) {
  let entry: { promise: Promise<T>; expires: number } | undefined;
  function clear() {
    entry = undefined;
  }
  function read(): Promise<T> {
    if (entry && Date.now() < entry.expires) return entry.promise;
    const promise = load();
    entry = { promise, expires: Date.now() + CACHE_TTL_MS };
    function discard() {
      if (entry?.promise === promise) clear();
    }
    promise.then((value) => {
      if (!reusable(value)) discard();
    }, discard);
    return promise;
  }
  return { read, clear };
}
