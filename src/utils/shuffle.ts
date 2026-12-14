function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleVideos<T>(items: readonly T[], seed: number): T[] {
  const copy = [...items];
  const rand = mulberry32(seed);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function formatViewCount(count?: number): string {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) {
    return '';
  }
  if (count >= 100_000_000) {
    return `${(count / 100_000_000).toFixed(1)}億次觀看`;
  }
  if (count >= 100_000) {
    return `${Math.round(count / 10_000)}萬次觀看`;
  }
  if (count >= 10_000) {
    return `${(count / 10_000).toFixed(1)}萬次觀看`;
  }
  return `${count.toLocaleString('en-US')}次觀看`;
}
