import assert from "node:assert/strict";
import test from "node:test";
import { shortReadCache } from "../lib/short-read-cache.ts";

test("shared reads expire after 30 seconds and clear immediately on save", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100 });
  let reads = 0;
  const cache = shortReadCache(async () => ++reads);
  assert.deepEqual(await Promise.all([cache.read(), cache.read()]), [1, 1]);
  t.mock.timers.tick(29_999);
  assert.equal(await cache.read(), 1);
  t.mock.timers.tick(1);
  assert.equal(await cache.read(), 2);
  cache.clear();
  assert.equal(await cache.read(), 3);
});

test("failed or incomplete reads retry and old requests cannot evict fresh data", async () => {
  let reads = 0;
  const cache = shortReadCache(async () => {
    if (++reads === 1) throw new Error("offline");
    return reads;
  }, (value) => value > 3);
  await assert.rejects(cache.read(), /offline/);
  assert.equal(await cache.read(), 2);
  const stale = cache.read();
  cache.clear();
  const fresh = cache.read();
  assert.equal(await stale, 3);
  assert.equal(await fresh, 4);
  assert.equal(await cache.read(), 4);
});
