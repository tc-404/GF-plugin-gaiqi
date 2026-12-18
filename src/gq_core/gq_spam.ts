// gq_spam: 刷屏检测，双窗口 burst + sustained，内存计数、权限门控、配置落盘
// 机制参考 MKbot 的 spam-flood-guard：短 10 秒 6 条 / 长 60 秒 12 条，命中禁言 10 分钟
import path from 'node:path';
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqJson } from '../gq_util/gq_json.ts';
import { gqPerm } from '../gq_util/gq_perm.ts';
import { gqMenuId } from '../gq_util/gq_menuid.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { gqMem } from '../gq_util/gq_mem.ts';
import { gqSend } from './gq_send.ts';
import { yzApi } from '../gq_yz/yz_api.ts';
import { yzStore } from '../gq_yz/yz_store.ts';
import { hmdStore } from '../gq_hbmd/hmd_store.ts';

type SpamCfg = {
  on: boolean;
  shortSec: number; shortCount: number;
  longSec: number; longCount: number;
  mute: boolean; muteSec: number; revoke: boolean; notify: boolean;
};
const DEF: SpamCfg = {
  on: false,
  shortSec: 10, shortCount: 6,
  longSec: 60, longCount: 12,
  mute: true, muteSec: 600, revoke: true, notify: false,
};
const MAP_CAP = 10_000;
const IDLE_TTL_SEC = 120;
const GROUP_IDLE_PURGE_SEC = 30 * 60;
const BAN_COOLDOWN_SEC = 30;
const SWEEP_INTERVAL_MS = 60_000;

type Win = { end: number; count: number };
type State = { burst: Win; sustained: Win; lastBanAt: number; lastTouchAt: number };
const states = new Map<string, State>();
const groupTouch = new Map<string, number>();
let sweepTimer: any = null;

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));
const num = (v: unknown, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const fixCfg = (v: any): SpamCfg => {
  const o = v && typeof v === 'object' ? v : {};
  return {
    on: o.on === true || o.on === '开',
    shortSec: clamp(num(o.shortSec, DEF.shortSec), 1, 60),
    shortCount: clamp(num(o.shortCount, DEF.shortCount), 2, 20),
    longSec: clamp(num(o.longSec, DEF.longSec), 30, 300),
    longCount: clamp(num(o.longCount, DEF.longCount), 5, 60),
    mute: o.mute !== false && o.mute !== '关闭',
    muteSec: clamp(num(o.muteSec, DEF.muteSec), 60, 86400),
    revoke: o.revoke !== false && o.revoke !== '关闭',
    notify: o.notify === true || o.notify === '开启',
  };
};
const file = (ctx: any): string => {
  const root = String(ctx?.dataPath || '').trim();
  return root ? path.join(root, 'spam.json') : '';
};
const read = (ctx: any): Record<string, any> => {
  const v = gqJson.read<any>(file(ctx), () => ({}));
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};
const write = (ctx: any, data: Record<string, any>): void => {
  gqJson.write(file(ctx), data);
};

const ln = (label: string, cmd: string): string => gqTx.link(label, 'spjc' + cmd);
const mark = (on: boolean): string => (on ? '🟢' : '🔴');
const MENU_MOD = 'spam';
const toggle = (on: boolean, name: string): string => ln(mark(on), name + (on ? '关' : '开'));

const key = (gid: string, uid: string): string => gid + ':' + uid;
const tick = (win: Win, sec: number, now: number): void => {
  if (now >= win.end) { win.end = now + sec; win.count = 1; }
  else win.count += 1;
};
const resetWin = (state: State, cfg: SpamCfg, now: number): void => {
  state.burst = { end: now + cfg.shortSec, count: 0 };
  state.sustained = { end: now + cfg.longSec, count: 0 };
};
const sweep = (): void => {
  const now = Math.floor(Date.now() / 1000);
  for (const [k, s] of [...states.entries()]) {
    if (now > Math.max(s.burst.end, s.sustained.end) + IDLE_TTL_SEC) states.delete(k);
  }
  for (const [gid, at] of [...groupTouch.entries()]) {
    if (now - at > GROUP_IDLE_PURGE_SEC) {
      const prefix = gid + ':';
      for (const k of [...states.keys()]) if (k.startsWith(prefix)) states.delete(k);
      groupTouch.delete(gid);
    }
  }
};

export const gqSpam = {
  getCfg(ctx: any, gid: string): SpamCfg {
    return fixCfg(read(ctx)[String(gid || '__default__')]);
  },

  editCfg(ctx: any, gid: string, fn: (c: SpamCfg) => void): SpamCfg {
    const data = read(ctx);
    const k = String(gid || '__default__');
    const c = fixCfg(data[k]);
    fn(c);
    data[k] = c;
    write(ctx, data);
    return c;
  },

  init(): void {
    if (sweepTimer) return;
    sweepTimer = setInterval(() => {
      try { sweep(); } catch { /* 清理失败不影响主流程 */ }
    }, SWEEP_INTERVAL_MS);
    sweepTimer.unref?.();
  },

  stop(): void {
    if (sweepTimer) { clearInterval(sweepTimer); sweepTimer = null; }
    states.clear();
    groupTouch.clear();
  },

  menu(ctx: any, gid: string): string {
    const c = gqSpam.getCfg(ctx, gid);
    return gqUi.join([
      gqUi.h2('刷屏检测'),
      '',
      '> 点击圆点开关，点蓝字可设置参数',
      ...(!c.mute && !c.revoke && !c.notify ? ['> 处罚全关，检测已跳过'] : []),
      '', gqUi.hr, '',
      `**总开关** ${toggle(c.on, '开关')}`,
      '',
      `**短窗口** ${c.shortSec} 秒内 ${c.shortCount} 条 ${ln('设置', `短窗口 ${c.shortSec} ${c.shortCount}`)}`,
      `**长窗口** ${c.longSec} 秒内 ${c.longCount} 条 ${ln('设置', `长窗口 ${c.longSec} ${c.longCount}`)}`,
      `**禁言** ${toggle(c.mute, '禁言')} ${Math.round(c.muteSec / 60)} 分钟 ${ln('设置', `禁言 ${Math.round(c.muteSec / 60)}`)}`,
      `**撤回** ${toggle(c.revoke, '撤回')}`,
      `**通知** ${toggle(c.notify, '通知')}`,
      '', gqUi.hr, '',
      ln('恢复默认', '重置'),
    ]);
  },

  async showMenu(ctx: any, gid: string): Promise<void> {
    const old = gqMenuId.get(ctx, MENU_MOD, gid);
    const res = await gqSend.md(ctx, gid, gqSpam.menu(ctx, gid));
    const id = gqSend.id(res);
    if (!id) return;
    gqMenuId.set(ctx, MENU_MOD, gid, id);
    if (old && old !== id) await gqSend.recall(ctx, gid, old);
  },

  async refreshMenu(ctx: any, gid: string): Promise<void> {
    await gqSpam.showMenu(ctx, gid);
  },

  async handle(ctx: any, ev: any): Promise<boolean> {
    if (!ev) return false;
    const t = String(ev.t ?? '');
    if (t !== 'GROUP_AT_MESSAGE_CREATE' && t !== 'GROUP_MESSAGE_CREATE') return false;
    const gid = gqTx.s(ev?.group_openid);
    if (!gid) return false;
    gqMem.put(gid, gqTx.s(ev.id));
    const raw = String(ev?.content ?? '')
      .replace(/<@[^>]*>/g, '')
      .replace(/<qqbot-at-user[^>]*>/gi, '')
      .replace(/^(?:@\S+[\t ]*)+/, '')
      .replace(/^\//, '')
      .replace(/^[\t ]+/, '');
    // spjc 前缀，或 MKbot 的中文命令
    let body = '';
    if (/^spjc/i.test(raw)) body = raw.slice(4).replace(/^[\t :：]*/, '');
    else if (/^查看刷屏检测$/.test(raw)) body = '菜单';
    else if (/^(设置刷屏间隔|设置刷屏次数|设置慢刷窗口|设置慢刷次数|设置刷屏禁言)\s*\d+$/.test(raw)) {
      body = raw; // 下面按中文别名单独处理
    } else return false;
    const compact = body.replace(/\s+/g, '');
    const parts = body.trim().split(/\s+/).filter(Boolean);
    const reply = (s: string): Promise<void> => gqSend.md(ctx, gid, s);
    const refresh = async (): Promise<void> => gqSpam.refreshMenu(ctx, gid);
    const canRead = gqPerm.canRead(ctx, ev);
    const canManage = gqPerm.canManage(ctx, ev);
    const setNum = (keyName: keyof SpamCfg, v: number, min: number, max: number): void => {
      gqSpam.editCfg(ctx, gid, (c) => { (c as any)[keyName] = clamp(v, min, max); });
    };

    if (!compact || compact === '菜单' || compact === '查看刷屏检测') { if (!canRead) return true; await refresh(); return true; }
    // 以下全是改配置的写指令：普通成员可看菜单，不能改
    if (!canManage) return true;
    if (compact === '开关开' || compact === '开关关') {
      const on = compact.endsWith('开');
      gqSpam.editCfg(ctx, gid, (c) => { c.on = on; });
      await refresh(); return true;
    }
    if (compact === '撤回开' || compact === '撤回关') {
      const on = compact.endsWith('开');
      gqSpam.editCfg(ctx, gid, (c) => { c.revoke = on; });
      await refresh(); return true;
    }
    if (compact === '通知开' || compact === '通知关') {
      const on = compact.endsWith('开');
      gqSpam.editCfg(ctx, gid, (c) => { c.notify = on; });
      await refresh(); return true;
    }
    if (compact === '禁言开' || compact === '禁言关') {
      const on = compact.endsWith('开');
      gqSpam.editCfg(ctx, gid, (c) => { c.mute = on; });
      await refresh(); return true;
    }
    if (compact === '重置') {
      gqSpam.editCfg(ctx, gid, (c) => Object.assign(c, DEF));
      await refresh(); return true;
    }
    if (compact.startsWith('短窗口') && parts.length === 3) {
      gqSpam.editCfg(ctx, gid, (c) => {
        c.shortSec = clamp(num(parts[1], c.shortSec), 1, 60);
        c.shortCount = clamp(num(parts[2], c.shortCount), 2, 20);
      });
      await refresh(); return true;
    }
    if (compact.startsWith('长窗口') && parts.length === 3) {
      gqSpam.editCfg(ctx, gid, (c) => {
        c.longSec = clamp(num(parts[1], c.longSec), 30, 300);
        c.longCount = clamp(num(parts[2], c.longCount), 5, 60);
      });
      await refresh(); return true;
    }
    if (compact.startsWith('禁言') && parts.length === 2) {
      setNum('muteSec', num(parts[1], 10) * 60, 60, 86400);
      await refresh(); return true;
    }
    // MKbot 中文别名：单字段设置
    const alias: [RegExp, keyof SpamCfg, number, number, number][] = [
      [/^设置刷屏间隔\s*(\d+)$/, 'shortSec', 1, 60, 1],
      [/^设置刷屏次数\s*(\d+)$/, 'shortCount', 2, 20, 1],
      [/^设置慢刷窗口\s*(\d+)$/, 'longSec', 30, 300, 1],
      [/^设置慢刷次数\s*(\d+)$/, 'longCount', 5, 60, 1],
      [/^设置刷屏禁言\s*(\d+)$/, 'muteSec', 60, 86400, 60],
    ];
    for (const [re, field, min, max, mul] of alias) {
      const m = body.match(re);
      if (m) {
        setNum(field, num(m[1], min) * mul, min, max);
        await reply(`已设置 · ${field} = ${clamp(num(m[1], min) * mul, min, max)}`);
        return true;
      }
    }
    await reply('✕ 没有这个指令 · 发 spjc 看菜单');
    return true;
  },

  // 热路径：返回 true 表示已处罚并中止后续指令处理
  async check(ctx: any, ev: any): Promise<boolean> {
    if (!ev) return false;
    const t = String(ev.t ?? '');
    if (t !== 'GROUP_AT_MESSAGE_CREATE' && t !== 'GROUP_MESSAGE_CREATE') return false;
    if (ev.author?.bot === true) return false;
    const gid = gqTx.s(ev?.group_openid);
    const uid = gqTx.s(ev?.author?.member_openid);
    if (!gid || !uid) return false;
    // 白名单豁免：黑白名单生效时白名单成员不参与刷屏统计；黑名单按普通用户处理
    if (hmdStore.effective(ctx, gid, uid) === 'white') return false;
    // 入群验证优先：待验成员的答题消息不参与刷屏统计，也不会被抬走
    if (yzStore.getSession(ctx, gid, uid)) return false;
    const cfg = gqSpam.getCfg(ctx, gid);
    if (!cfg.on) return false;
    // 三种处罚全关时没必要计数，更不能命中后吞掉消息
    if (!cfg.mute && !cfg.revoke && !cfg.notify) return false;
    const role = String(ev?.author?.member_role ?? '');
    if (role === 'admin' || role === 'owner' || role === 'bot') return false;
    if (!await yzApi.isAdmin(ctx, gid)) return false;
    // 身份直接用事件里的 member_role，不再调 /members/{uid}：该接口没内邀权限会 400
    const now = Math.floor(Date.now() / 1000);
    groupTouch.set(gid, now);
    const k = key(gid, uid);
    let s = states.get(k);
    if (!s) {
      if (states.size >= MAP_CAP) {
        const first = states.keys().next().value;
        if (first) states.delete(first);
      }
      s = { burst: { end: 0, count: 0 }, sustained: { end: 0, count: 0 }, lastBanAt: 0, lastTouchAt: now };
      states.set(k, s);
    }
    s.lastTouchAt = now;
    tick(s.burst, cfg.shortSec, now);
    tick(s.sustained, cfg.longSec, now);
    const burstHit = s.burst.count >= cfg.shortCount;
    const longHit = s.sustained.count >= cfg.longCount;
    if ((burstHit || longHit) && now - s.lastBanAt >= BAN_COOLDOWN_SEC) {
      const why = burstHit ? '短窗口' : '长窗口';
      if (cfg.revoke) await gqSend.recall(ctx, gid, gqTx.s(ev.id));
      let done = '已处理';
      if (cfg.mute) {
        const ok = await yzApi.mute(ctx, gid, uid, cfg.muteSec * 1000);
        if (!ok) done = '禁言没成功，检查机器人权限';
      } else {
        done = '已撤回消息（未禁言）';
      }
      if (cfg.notify) {
        await gqSend.md(ctx, gid, `${gqUi.at(uid)} 检测到刷屏行为（${why}），${done}。`, {}, false);
      }
      s.lastBanAt = now;
      resetWin(s, cfg, now);
      return true;
    }
    return false;
  },
};
