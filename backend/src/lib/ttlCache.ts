export function createTtlCache<T>(ttlMs: number, now: () => number = Date.now) {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error("Cache TTL must be a positive number.");
  }

  let generation = 0;
  let cached: { value: T; expiresAt: number } | null = null;
  let inFlight: { generation: number; promise: Promise<T> } | null = null;

  return {
    async getOrLoad(load: () => Promise<T>): Promise<T> {
      const currentTime = now();
      if (cached && currentTime < cached.expiresAt) return cached.value;

      const requestedGeneration = generation;
      if (inFlight?.generation === requestedGeneration) return inFlight.promise;

      const promise = load();
      inFlight = { generation: requestedGeneration, promise };
      try {
        const value = await promise;
        if (generation === requestedGeneration) {
          cached = { value, expiresAt: now() + ttlMs };
        }
        return value;
      } finally {
        if (inFlight?.promise === promise) inFlight = null;
      }
    },
    invalidate() {
      generation += 1;
      cached = null;
      inFlight = null;
    }
  };
}
