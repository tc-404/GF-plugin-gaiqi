// gq_back: 每张「页面消息」的回退口令。点它等于撤回这条 + 重新打开菜单。
import { randomBytes } from 'node:crypto';
import { gqTx } from './gq_tx.ts';

type gqBackItem = { gid: string; mid: string; ts: number };

const TTL = 18e5;

// 同一块地方反复出现「返回菜单」最像模板，这里换着叫，同一个群不连续重复
const LABELS = ['回主菜单', '换个设置', '回面板', '换一项调', '回到设置', '重新挑一项'];

export const gqBack = {
  map: new Map<string, gqBackItem>(),
  last: new Map<string, string>(),

  label(gid: string): string {
    const prev = gqBack.last.get(gid) || '';
    const pool = LABELS.filter((x) => x !== prev);
    const pick = pool[Math.floor(Math.random() * pool.length)] || LABELS[0];
    gqBack.last.set(gid, pick);
    return pick;
  },

  // prefix 是 rqsh / rqyz，决定点击后由哪一侧接住
  make(gid: string, prefix: string): { token: string; link: string } {
    const now = Date.now();
    for (const [k, v] of gqBack.map) if (now - v.ts > TTL) gqBack.map.delete(k);
    let token = randomBytes(4).toString('hex');
    while (gqBack.map.has(token)) token = randomBytes(4).toString('hex');
    gqBack.map.set(token, { gid, mid: '', ts: now });
    return { token, link: gqTx.link(gqBack.label(gid), `${prefix}回${token}`) };
  },

  // 消息发出去才知道 id，回头补上
  bind(token: string, mid: string): void {
    const it = gqBack.map.get(token);
    if (it && mid) it.mid = mid;
  },

  take(token: string): gqBackItem | null {
    const k = token.trim().toLowerCase();
    const it = gqBack.map.get(k);
    if (!it) return null;
    gqBack.map.delete(k);
    return Date.now() - it.ts > TTL ? null : it;
  },
};
