/**
 * Maps `items` with at most `limit` calls of `fn` running at once and keeps the order of the input.
 * Use it for per-row reads on a list screen. One query after the other costs one network round trip each on a remote
 * database; all at once can empty the connection pool. A small limit gives most of the gain and keeps the pool free.
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return out;
}
