// gq_mem: 请求去重与最近消息凭证，按群隔离
type gqMid = { id: string; ts: number };

export const gqMem = {
  seen: new Map<string, number>(),
  mid: new Map<string, gqMid>(),

  take(key: string): boolean {
    const now = Date.now();
    for (const [k, ts] of gqMem.seen) if (now - ts > 6e5) gqMem.seen.delete(k);
    if (!key || gqMem.seen.has(key)) return false;
    gqMem.seen.set(key, now);
    return true;
  },

  put(gid: string, id: string): void {
    if (gid && id) gqMem.mid.set(gid, { id, ts: Date.now() });
  },

  get(gid: string): string {
    const it = gqMem.mid.get(gid);
    if (!it || Date.now() - it.ts > 3e6) return '';
    return it.id;
  },
};
