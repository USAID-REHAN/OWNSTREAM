/** Waits, or stops waiting as soon as the signal is aborted. Never throws. */
export function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

/** Stops waiting after a while; the work itself goes on in the background. Returns null then, or when it failed. */
export async function atMost<T>(ms: number, work: Promise<T>): Promise<T | null> {
  const stop = new AbortController();
  try {
    return await Promise.race([work, wait(ms, stop.signal).then(() => null)]);
  } catch {
    return null;
  } finally {
    stop.abort();
  }
}
