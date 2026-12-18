// gq_pending: 人工处理的随机凭据，短时有效
import { randomBytes } from 'node:crypto';

type gqPend = {
  pair: string; gid: string; uid: string; jid: string;
  op: 'approve' | 'decline'; blacklist: boolean; ts: number; self?: string;
};

export const gqPending = {
  map: new Map<string, gqPend>(),
  // 发过的 ID 留痕：只对它们回「无效/过期」，别人的数字消息不碰
  recent: new Map<string, number>(),

  known(token: string): boolean {
    const k = token.trim().toLowerCase();
    const now = Date.now();
    for (const [key, ts] of gqPending.recent) if (now - ts > 18e5) gqPending.recent.delete(key);
    return gqPending.map.has(k) || gqPending.recent.has(k);
  },

  add(gid: string, uid: string, jid: string, blacklist: boolean): { yes: string; no: string } {
    const rnd = (): string => {
      let k = randomBytes(4).toString('hex');
      while (gqPending.map.has(k)) k = randomBytes(4).toString('hex');
      return k;
    };
    const yes = rnd();
    const no = rnd();
    const base = { pair: '', gid, uid, jid, blacklist, ts: Date.now() };
    gqPending.map.set(yes, { ...base, pair: no, op: 'approve' });
    gqPending.map.set(no, { ...base, pair: yes, op: 'decline' });
    gqPending.recent.set(yes, base.ts);
    gqPending.recent.set(no, base.ts);
    return { yes, no };
  },

  take(token: string): gqPend | null {
    const k = token.trim();
    const now = Date.now();
    for (const [key, v] of gqPending.map) if (now - v.ts > 18e5) gqPending.map.delete(key);
    const hit = gqPending.map.get(k);
    if (!hit) return null;
    hit.self = k;
    gqPending.map.delete(k);
    gqPending.map.delete(hit.pair);
    return hit;
  },

  back(hit: gqPend): void {
    if (!hit?.self || !hit?.pair) return;
    const mate: gqPend = { ...hit, pair: hit.self, op: hit.op === 'approve' ? 'decline' : 'approve' };
    gqPending.map.set(hit.self, hit);
    gqPending.map.set(hit.pair, mate);
  },
};
