// gq_jylb: 禁言查询，走官方群禁言状态接口；被动优先，逐个/全部解禁
import { randomBytes } from 'node:crypto';
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqTz } from '../gq_util/gq_tz.ts';
import { gqPerm } from '../gq_util/gq_perm.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { gqAva } from '../gq_fmt/gq_ava.ts';
import { gqMem } from '../gq_util/gq_mem.ts';
import { gqMenu } from '../gq_fmt/gq_menu.ts';
import { gqSend } from './gq_send.ts';
import { yzApi } from '../gq_yz/yz_api.ts';

const PAGE = 6;
const TTL = 18e5;

type JylbItem = { gid: string; uid: string; all: boolean; ts: number };
type JylbMember = { member_openid: string; username?: string; mute_expire_at: string };

// 禁言到期时间统一按北京时间展示，不跟宿主进程时区走
const stamp = (d: Date): string => gqTz.stamp(d);

const countdown = (ms: number): string => {
  let s = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  if (d) return `${d}天${h}小时`;
  if (h) return `${h}小时${m}分`;
  if (m) return `${m}分${s}秒`;
  return `${s}秒`;
};

const link = (label: string, cmd: string): string => gqTx.link(label, cmd);

// 页码：当前页 ±2 加首尾，最多 7 个，中间用省略号隔开
const pageParts = (cur: number, total: number): string[] => {
  const set = new Set<number>([1, total]);
  for (let i = cur - 2; i <= cur + 2; i++) if (i >= 1 && i <= total) set.add(i);
  const out: string[] = [];
  let prev = 0;
  for (const n of [...set].sort((a, b) => a - b)) {
    if (prev && n - prev > 1) out.push('…');
    out.push(n === cur ? gqUi.b(String(n)) : link(String(n), 'jylb页' + n));
    prev = n;
  }
  return out;
};

export const gqJylb = {
  tokens: new Map<string, JylbItem>(),
  pages: new Map<string, number>(),
  cache: new Map<string, { list: JylbMember[]; ts: number }>(),

  token(gid: string, uid = '', all = false): string {
    const now = Date.now();
    for (const [k, v] of gqJylb.tokens) if (now - v.ts > TTL) gqJylb.tokens.delete(k);
    let k = randomBytes(4).toString('hex');
    while (gqJylb.tokens.has(k)) k = randomBytes(4).toString('hex');
    gqJylb.tokens.set(k, { gid, uid, all, ts: now });
    return k;
  },

  take(token: string): JylbItem | null {
    const k = token.trim().toLowerCase();
    const it = gqJylb.tokens.get(k);
    if (!it) return null;
    gqJylb.tokens.delete(k);
    return Date.now() - it.ts > TTL ? null : it;
  },

  async list(ctx: any, gid: string, force = false): Promise<JylbMember[]> {
    const hit = gqJylb.cache.get(gid);
    if (!force && hit && Date.now() - hit.ts < 30e3) return hit.list;
    const res: any = await yzApi.get(ctx, `/v2/groups/${gid}/restrict_chat_setting`);
    const data = res?.data ?? res;
    const list: JylbMember[] = Array.isArray(data?.members)
      ? data.members.filter((m: any) => m?.member_openid && gqTx.s(m.mute_expire_at))
      : [];
    gqJylb.cache.set(gid, { list, ts: Date.now() });
    return list;
  },

  card(ctx: any, gid: string, m: JylbMember): string {
    const uid = gqTx.s(m.member_openid);
    const ava = gqAva.url(ctx, { member_openid: uid });
    const name = gqTx.name(m.username) || gqTx.short(uid);
    const d = gqTx.date(m.mute_expire_at);
    const until = d ? stamp(d) : '未知时间';
    const left = d ? countdown(d.getTime() - Date.now()) : '';
    const act = link('解禁', 'jylb解禁' + gqJylb.token(gid, uid));
    const line = `禁言至 ${until}${left ? ' · 倒计时' + left : ''} · ${act}`;
    return gqUi.lines(
      `${ava ? `![#32px #32px](${ava}) ` : ''}${name}`,
      gqUi.quote(line),
    );
  },

  async page(ctx: any, gid: string, key: string, action: 'start' | 'prev' | 'next' | number): Promise<string> {
    let p = gqJylb.pages.get(key) || 0;
    let list: JylbMember[];
    try {
      list = await gqJylb.list(ctx, gid, action === 'start');
    } catch (err: any) {
      return gqMenu.bad('拉取禁言列表失败 · ' + gqTx.md(err?.message || err));
    }
    const total = Math.max(1, Math.ceil(list.length / PAGE));
    if (action === 'start') p = 0;
    else if (action === 'next') p += 1;
    else if (action === 'prev') p = Math.max(0, p - 1);
    else p = action - 1;
    p = Math.max(0, Math.min(total - 1, p));
    gqJylb.pages.set(key, p);

    // 一个人都没有时不套格式化骨架，直接给一句专属文案
    if (!list.length) return '✓ 当前没有禁言成员';

    const out: string[] = [gqUi.h2(`禁言查询 · ${list.length} 人`)];
    const slice = list.slice(p * PAGE, (p + 1) * PAGE);
    out.push('');
    for (const m of slice) out.push(gqJylb.card(ctx, gid, m), '');

    const nav: string[] = [];
    if (p > 0) nav.push(link('上一页', 'jylb上一页'));
    nav.push(...pageParts(p + 1, total));
    if (p < total - 1) nav.push(link('下一页', 'jylb下一页'));
    nav.push(link('全部解禁', 'jylb全部解禁' + gqJylb.token(gid, '', true)));
    out.push(gqUi.hr, '', `第 ${p + 1}/${total} 页`, '', gqUi.row(...nav));
    return gqUi.join(out);
  },

  async handle(ctx: any, ev: any): Promise<boolean> {
    if (!ev) return false;
    if (ev.t !== 'GROUP_AT_MESSAGE_CREATE' && ev.t !== 'GROUP_MESSAGE_CREATE') return false;
    const raw = gqTx.s(ev?.content).replace(/^(?:<@!?[^>]*>\s*)+/, '').replace(/^\//, '').trim();
    if (!/^jylb/i.test(raw)) return false;
    const gid = gqTx.s(ev?.group_openid);
    if (!gid) return true;
    gqMem.put(gid, gqTx.s(ev?.id));

    const text = raw.slice(4).replace(/^[\s:：]*/, '').trim();
    const compact = text.replace(/\s+/g, '');
    const reply = (msg: string): Promise<void> => gqSend.md(ctx, gid, msg);
    const key = gid + gqTx.s(ev?.author?.member_openid);
    const canRead = gqPerm.canRead(ctx, ev);
    const canManage = gqPerm.canManage(ctx, ev);

    if (!text || /^菜单$/i.test(compact)) { if (!canRead) return true; return void reply(await gqJylb.page(ctx, gid, key, 'start')); }
    if (compact === '上一页') { if (!canRead) return true; return void reply(await gqJylb.page(ctx, gid, key, 'prev')); }
    if (compact === '下一页') { if (!canRead) return true; return void reply(await gqJylb.page(ctx, gid, key, 'next')); }
    const jump = compact.match(/^页(\d+)$/);
    if (jump) { if (!canRead) return true; return void reply(await gqJylb.page(ctx, gid, key, Number(jump[1]))); }

    const allHit = compact.match(/^全部解禁([0-9a-f]{8})$/i);
    if (allHit) {
      // 解禁是管理操作：普通成员点了解禁链接也只会静默忽略，不消耗口令
      if (!canManage) return true;
      const it = gqJylb.take(allHit[1]);
      if (!it || it.gid !== gid || !it.all) return void reply(gqMenu.bad('这个解禁链接已失效'));
      const list = await gqJylb.list(ctx, gid);
      for (const m of list) await yzApi.unmute(ctx, gid, gqTx.s(m.member_openid));
      const after = await gqJylb.list(ctx, gid, true);
      const left = after.filter((m) => list.some((x) => gqTx.s(x.member_openid) === gqTx.s(m.member_openid)));
      if (left.length) return void reply(gqMenu.bad(`还有 ${left.length} 人没解掉，检查机器人禁言权限`));
      return void reply(gqMenu.done(`已解禁 ${list.length} 人`));
    }

    const oneHit = compact.match(/^解禁([0-9a-f]{8})$/i);
    if (oneHit) {
      if (!canManage) return true;
      const it = gqJylb.take(oneHit[1]);
      if (!it || it.gid !== gid || !it.uid) return void reply(gqMenu.bad('这个解禁链接已失效'));
      await yzApi.unmute(ctx, gid, it.uid);
      const after = await gqJylb.list(ctx, gid, true);
      if (after.some((m) => gqTx.s(m.member_openid) === it.uid)) {
        return void reply(gqMenu.bad('解禁没成功，检查机器人禁言权限'));
      }
      return void reply(gqMenu.done(`已解禁 ${gqUi.c(gqTx.short(it.uid))}`));
    }

    if (!canRead) return true;
    return void reply(gqMenu.bad('没有这个指令 · 发 jylb 看禁言列表'));
  },
};
