import assert from "node:assert/strict";
import { test } from "node:test";
import { createTtlCache } from "./ttlCache";

test("TTL cache shares loads, expires values, and invalidates", async () => {
  let now = 0;
  let loads = 0;
  const cache = createTtlCache<string[]>(30_000, () => now);
  const load = async () => {
    loads += 1;
    return [`load-${loads}`];
  };

  const [first, shared] = await Promise.all([
    cache.getOrLoad(load),
    cache.getOrLoad(load)
  ]);
  assert.deepEqual(first, ["load-1"]);
  assert.deepEqual(shared, ["load-1"]);
  assert.deepEqual(await cache.getOrLoad(load), ["load-1"]);
  assert.equal(loads, 1);

  now = 30_000;
  assert.deepEqual(await cache.getOrLoad(load), ["load-2"]);
  cache.invalidate();
  assert.deepEqual(await cache.getOrLoad(load), ["load-3"]);
});

test("invalidation prevents an in-flight load from repopulating stale data", async () => {
  let resolveFirst!: (value: string[]) => void;
  let loads = 0;
  const cache = createTtlCache<string[]>(30_000);
  const firstLoad = cache.getOrLoad(() => {
    loads += 1;
    return new Promise<string[]>((resolve) => {
      resolveFirst = resolve;
    });
  });

  cache.invalidate();
  const fresh = await cache.getOrLoad(async () => {
    loads += 1;
    return ["fresh"];
  });
  resolveFirst(["stale"]);
  assert.deepEqual(await firstLoad, ["stale"]);
  assert.deepEqual(fresh, ["fresh"]);
  assert.deepEqual(await cache.getOrLoad(async () => ["unexpected"]), ["fresh"]);
  assert.equal(loads, 2);
});
