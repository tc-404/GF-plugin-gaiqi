// hmd_kick: 黑白名单统一踢人封装。
// 规则：机器人必须是管理员/群主；白名单保护生效时跳过；首次每批最多 20 人。
// 排除法：首次合并踢出失败且该批 ≥2 人时，逐级二分拆批重试（备用方案一/二/…），
// 直到拆成单人；每轮先撤回上一轮提示再发新提示，最终由调用方逐个用户输出结果。
// 频控：接口 30 次/分钟，命中超频类报错等待 60 秒重试（最多 3 次）。
// 注意：不调 GET /members/{uid} 预查目标身份（该接口不少机器人没权限，直接 400）。
import { gqTx } from '../gq_util/gq_tx.ts';
import { yzApi } from '../gq_yz/yz_api.ts';
import { gqSend } from '../gq_core/gq_send.ts';
import { hmdStore } from './hmd_store.ts';

export const KICK_BATCH = 20;
const ROLE_RANK: Record<string, number> = { member: 1, admin: 2, owner: 3 };
const RATE_WAIT_MS = 60_000;
const RATE_RETRIES = 3;
const RATE_RE = /超频|频控|频率|频繁|限流|too many|rate.?limit|QPM|\b429\b/i;

export type KickItem = { uid: string; status: 'ok' | 'fail' | 'white'; error?: string };
export type KickResult = {
  ok: string[];        // 已成功移出
  white: string[];     // 白名单保护
  fail: string[];      // 接口调用失败（含排除法的最终失败）
  noPerm: boolean;     // 机器人自己不是管理员/群主
  errors: string[];    // 接口失败原因（去重）
  items: KickItem[];   // 按目标原始顺序逐个给出结果，给最终报告用
};

const empty = (): KickResult => ({ ok: [], white: [], fail: [], noPerm: false, errors: [], items: [] });

// 接口错误压成一句人话：去掉完整 URL / HTML / JSON 尾巴，只留 HTTP 码与平台说明
const cleanErr = (msg: unknown): string => {
  const s = String(msg || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const code = (s.match(/HTTP\s*(\d{3})/i) || [])[1] || '';
  let tail = s.replace(/^.*?https?:\/\/\S+\s*/i, '').replace(/[{[].*$/, '').trim();
  tail = tail.replace(/^[\s:：-]+/, '').slice(0, 60);
  if (code) return `HTTP ${code}${tail ? ' ' + tail : ''}`;
  return s.slice(0, 60);
};

const CN = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const cnNum = (n: number): string => (n <= 10 ? CN[n] || String(n) : String(n));

const planNotice = (plan: number): string => {
  if (plan === 1) return '正在使用备用方案一，该方案可能耗时较久，请耐心等待';
  return `备用方案${cnNum(plan - 1)}无法适当的处理解决，已启用备用方案${cnNum(plan)}，该方案可能耗时较久，请耐心等待`;
};

// 机器人自身身份缓存：bot_state 不该每条消息都打一次（每条消息入口都会走到黑名单判定）
const botCache = new Map<string, { rank: number; ts: number }>();

export const hmdRole = {
  rank(role: unknown): number {
    return ROLE_RANK[gqTx.s(role)] || 0;
  },
  // 机器人自身身份：0=无权限，1=成员，2=管理员，3=群主（走 bot_state，不涉及成员详情接口）
  async botRank(ctx: any, gid: string): Promise<number> {
    const hit = botCache.get(gid);
    if (hit && Date.now() - hit.ts < (hit.rank >= 2 ? 300_000 : 60_000)) return hit.rank;
    try {
      const res: any = await yzApi.get(ctx, `/v2/groups/${gid}/bot_state`);
      const data = res?.data ?? res;
      const rank = hmdRole.rank(data?.member_role);
      botCache.set(gid, { rank, ts: Date.now() });
      return rank;
    } catch {
      botCache.delete(gid);
      return 0;
    }
  },
  // 测试/换号时清缓存
  clearCache(): void { botCache.clear(); },
};

type KickCall = { ok: boolean; err: string };

// 单次分片调用；命中超频类错误等 60 秒重试，最多重试 RATE_RETRIES 次
const callBatch = async (ctx: any, gid: string, ids: string[]): Promise<KickCall> => {
  let last = '';
  for (let attempt = 0; attempt <= RATE_RETRIES; attempt++) {
    const res = await yzApi.kickMany(ctx, gid, ids);
    if (res.ok) return { ok: true, err: '' };
    last = res.err;
    if (!RATE_RE.test(res.err) || attempt === RATE_RETRIES) break;
    await hmdKick.sleep(RATE_WAIT_MS);
  }
  return { ok: false, err: last };
};

// 备用方案：失败批 ≥2 人时逐级二分（17→9+8，9→5+4…一直到单人），同级别同时调用
const fallback = async (
  ctx: any, gid: string, root: string[],
): Promise<{ ok: string[]; fail: [string, string][]; errors: string[] }> => {
  const ok: string[] = [];
  const fail: [string, string][] = [];
  const errors: string[] = [];
  let pending: string[][] = [root];
  let plan = 1;
  let noticeId = '';

  const setNotice = async (text: string): Promise<void> => {
    if (noticeId) { const old = noticeId; noticeId = ''; await gqSend.recall(ctx, gid, old); }
    try {
      const res = await gqSend.md(ctx, gid, text);
      noticeId = gqSend.id(res);
    } catch { noticeId = ''; }
  };
  const clearNotice = async (): Promise<void> => {
    if (!noticeId) return;
    const old = noticeId;
    noticeId = '';
    await gqSend.recall(ctx, gid, old);
  };

  while (pending.length) {
    const splittable: string[][] = [];
    for (const g of pending) {
      if (g.length >= 2) splittable.push(g);
      else if (g.length === 1) fail.push([g[0], '']); // 单人踢不动就是踢不动，不再拆分
    }
    if (!splittable.length) break;

    await setNotice(planNotice(plan));

    const tasks: string[][] = [];
    for (const g of splittable) {
      const half = Math.ceil(g.length / 2); // 单数时前一组多一个：17→9+8
      tasks.push(g.slice(0, half));
      tasks.push(g.slice(half));
    }
    const results = await Promise.all(tasks.map(async (ids) => ({ ids, res: await callBatch(ctx, gid, ids) })));
    const next: string[][] = [];
    for (const r of results) {
      if (r.res.ok) { ok.push(...r.ids); continue; }
      const msg = cleanErr(r.res.err);
      if (msg && !errors.includes(msg)) errors.push(msg);
      if (r.ids.length === 1) fail.push([r.ids[0], msg]);
      else next.push(r.ids);
    }
    pending = next;
    plan += 1;
  }

  await clearNotice();
  return { ok, fail, errors };
};

export type KickHint = { role?: string; bot?: boolean };

export const hmdKick = {
  // 可替换：测试里把 60 秒等待换成即时返回
  sleep: (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, Math.max(0, ms)); }),

  // exclude：不能被移出的 id（机器人/操作者自己）；不会进任何结果栏
  // hints：调用方从消息事件 mentions 拿到的目标身份（member_role / bot），用来提前排除踢不动的目标
  async kick(ctx: any, gid: string, uids: string[], exclude: string[] = [], hints: Record<string, KickHint> = {}): Promise<KickResult> {
    const out = empty();
    const skip = new Set((exclude || []).map((x) => gqTx.s(x)).filter(Boolean));
    const list: string[] = [];
    for (const raw of uids || []) {
      const id = gqTx.s(raw);
      if (id && !skip.has(id) && !list.includes(id)) list.push(id);
    }
    if (!list.length) return out;
    const bRank = await hmdRole.botRank(ctx, gid);
    if (bRank < 2) { out.noPerm = true; return out; }

    const white: string[] = [];
    const targets: string[] = [];
    const blocked = new Map<string, string>();
    for (const uid of list) {
      // 白名单保护：最终身份不是黑名单就不踢（白名单优先于黑名单）
      if (hmdStore.effective(ctx, gid, uid) === 'white') { white.push(uid); continue; }
      const h = hints[uid];
      // QQ 接口设定：机器人账号不可被移除（报「机器人或操作者自身不可被移除」），别放进批次连累整批
      if (h?.bot) { blocked.set(uid, '机器人账号，QQ 接口不可移出'); continue; }
      if (h?.role) {
        const rank = hmdRole.rank(h.role);
        if (rank >= 9) { blocked.set(uid, '机器人账号，QQ 接口不可移出'); continue; }
        // 群主/管理员等身份不低于机器人的目标直接跳过，避免整批被接口拒绝
        if (rank > 0 && rank >= bRank) { blocked.set(uid, '身份不低于机器人'); continue; }
      }
      targets.push(uid);
    }

    const ok: string[] = [];
    const fail = new Map<string, string>();
    const errors: string[] = [];
    for (const [uid, why] of blocked) {
      fail.set(uid, why);
      if (why && !errors.includes(why)) errors.push(why);
    }

    // 首次合并踢出：每批最多 20 人，按原顺序串行
    for (let i = 0; i < targets.length; i += KICK_BATCH) {
      const chunk = targets.slice(i, i + KICK_BATCH);
      const res = await callBatch(ctx, gid, chunk);
      if (res.ok) { ok.push(...chunk); continue; }
      if (chunk.length < 2) {
        // 只有一个人：踢不了就是踢不了，不走备用方案
        const msg = cleanErr(res.err);
        fail.set(chunk[0], msg);
        if (msg && !errors.includes(msg)) errors.push(msg);
        continue;
      }
      // 失败且 ≥2 人：进备用方案排除法
      const sub = await fallback(ctx, gid, chunk);
      for (const u of sub.ok) ok.push(u);
      for (const [u, why] of sub.fail) { fail.set(u, why); if (why && !errors.includes(why)) errors.push(why); }
    }

    const okSet = new Set(ok);
    const whiteSet = new Set(white);
    out.items = list.map((uid) => {
      if (whiteSet.has(uid)) return { uid, status: 'white' as const };
      if (okSet.has(uid)) return { uid, status: 'ok' as const };
      return { uid, status: 'fail' as const, error: fail.get(uid) || '' };
    });
    out.ok = list.filter((u) => okSet.has(u));
    out.white = list.filter((u) => whiteSet.has(u));
    out.fail = list.filter((u) => !okSet.has(u) && !whiteSet.has(u));
    out.errors = errors;
    return out;
  },
};
