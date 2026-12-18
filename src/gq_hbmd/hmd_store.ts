// hmd_store: 黑白名单本地数据。全局一份 + 每个群一份，落 dataPath/hbmd.json。
// 优先级（对齐 MKbot）：全局白 > 全局黑 > 单群白 > 单群黑；同级黑白互斥，添加时自动转移。
import path from 'node:path';
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqJson } from '../gq_util/gq_json.ts';

export type HmdScope = 'global' | 'group';
export type HmdKind = 'black' | 'white';
export type HmdStatus = 'white' | 'black' | 'none';

type ScopeData = { black: string[]; white: string[]; reasons: Record<string, string> };
export type GroupData = ScopeData & { on: boolean; autoBlack: boolean };
export type HmdData = { globalOn: boolean; global: ScopeData; groups: Record<string, GroupData> };

const file = (ctx: any): string => {
  const root = String(ctx?.dataPath || '').trim();
  return root ? path.join(root, 'hbmd.json') : '';
};

const strList = (v: any): string[] => {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const x of v) {
    const id = gqTx.s(x);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
};

const strMap = (v: any): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, val] of Object.entries(v)) {
    const key = gqTx.s(k);
    if (key && typeof val === 'string' && val.trim()) out[key] = val.trim();
  }
  return out;
};

const normScope = (v: any): ScopeData => {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  return { black: strList(o.black), white: strList(o.white), reasons: strMap(o.reasons) };
};

const read = (ctx: any): HmdData => {
  const v = gqJson.read<any>(file(ctx), () => ({}));
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const groups: Record<string, GroupData> = {};
  const src = o.groups && typeof o.groups === 'object' && !Array.isArray(o.groups) ? o.groups : {};
  for (const [gid, g] of Object.entries(src)) {
    const key = gqTx.s(gid);
    if (!key) continue;
    groups[key] = { on: (g as any)?.on === true, autoBlack: (g as any)?.autoBlack === true, ...normScope(g) };
  }
  return { globalOn: o.globalOn === true, global: normScope(o.global), groups };
};

const write = (ctx: any, d: HmdData): void => {
  const f = file(ctx);
  if (!f) return;
  missing = '';
  gqJson.write(f, d);
};

const edit = <T>(ctx: any, fn: (d: HmdData) => T): T => {
  const d = read(ctx);
  const out = fn(d);
  write(ctx, d);
  return out;
};

const groupOf = (d: HmdData, gid: string): GroupData => {
  const g = gqTx.s(gid);
  if (!d.groups[g]) d.groups[g] = { on: false, autoBlack: false, black: [], white: [], reasons: {} };
  return d.groups[g];
};

const scopeOf = (d: HmdData, scope: HmdScope, gid: string): ScopeData => scope === 'global' ? d.global : groupOf(d, gid);

// 热路径（每条消息的刷屏/禁发/解析检查）只读缓存、不拷贝。
// 文件从未写过时记住「不存在」，避免每条消息都 statSync 抛一次 ENOENT；本模块写入后清除。
let missing = '';
const raw = (ctx: any): any => {
  const f = file(ctx);
  if (!f || f === missing) return null;
  const v = gqJson.read<any>(f, () => null);
  if (v === null) { missing = f; return null; }
  return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
};
const hit = (arr: any, id: string): boolean => Array.isArray(arr) && arr.some((x: any) => String(x) === id);

const MAX_REASON = 100;

export const hmdStore = {
  file: (ctx: any): string => file(ctx),

  // 任意一个开关开着就算有生效范围（本群开关只管本群名单，全局开关只管全局名单，互不依赖）
  active(ctx: any, gid: string): boolean {
    const d = raw(ctx);
    if (!d) return false;
    const g = d.groups && typeof d.groups === 'object' ? d.groups[gid] : null;
    return d.globalOn === true || (!!g && g.on === true);
  },

  isGlobalOn(ctx: any): boolean {
    const d = raw(ctx);
    return !!d && d.globalOn === true;
  },

  isGroupOn(ctx: any, gid: string): boolean {
    const d = raw(ctx);
    const g = d?.groups && typeof d.groups === 'object' ? d.groups[gid] : null;
    return !!g && g.on === true;
  },

  // 生效状态：全局开关只管全局名单，本群开关只管本群名单，各自独立；
  // 只解析已开启开关对应的名单，优先级仍是 全局白 > 全局黑 > 本群白 > 本群黑
  effective(ctx: any, gid: string, uid: unknown): HmdStatus {
    const id = gqTx.s(uid);
    if (!id) return 'none';
    const d = raw(ctx);
    if (!d) return 'none';
    const g = d.groups && typeof d.groups === 'object' ? d.groups[gid] : null;
    const globalOn = d.globalOn === true;
    const groupOn = !!g && g.on === true;
    if (!globalOn && !groupOn) return 'none';
    if (globalOn) {
      if (hit(d.global?.white, id)) return 'white';
      if (hit(d.global?.black, id)) return 'black';
    }
    if (groupOn) {
      if (hit(g.white, id)) return 'white';
      if (hit(g.black, id)) return 'black';
    }
    return 'none';
  },

  setGlobalOn(ctx: any, on: boolean): void {
    edit(ctx, (d) => { d.globalOn = on; });
  },

  setGroupOn(ctx: any, gid: string, on: boolean): void {
    edit(ctx, (d) => { groupOf(d, gid).on = on; });
  },

  // 本群退群自动拉黑：与「本群开关」同时开启才生效
  setAutoBlack(ctx: any, gid: string, on: boolean): void {
    edit(ctx, (d) => { groupOf(d, gid).autoBlack = on; });
  },

  // WebUI 整组保存：只改本群配置，不动全局名单
  saveGroup(ctx: any, gid: string, v: any): void {
    const o = v && typeof v === 'object' ? v : {};
    edit(ctx, (d) => {
      const g = groupOf(d, gid);
      if (typeof o.on === 'boolean') g.on = o.on;
      if (typeof o.autoBlack === 'boolean') g.autoBlack = o.autoBlack;
      if (Array.isArray(o.black)) g.black = strList(o.black);
      if (Array.isArray(o.white)) g.white = strList(o.white);
      if (o.reasons && typeof o.reasons === 'object') {
        const keep: Record<string, string> = {};
        for (const [k, val] of Object.entries(strMap(o.reasons))) {
          if (g.black.includes(k)) keep[k] = val;
        }
        g.reasons = keep;
      }
      for (const k of Object.keys(g.reasons)) if (!g.black.includes(k)) delete g.reasons[k];
      return '';
    });
  },

  autoBlackOn(ctx: any, gid: string): boolean {
    const d = raw(ctx);
    const g = d?.groups && typeof d.groups === 'object' ? d.groups[gid] : null;
    return !!g && g.on === true && g.autoBlack === true;
  },

  // 退群自动拉黑：返回 off=功能未生效 / white=白名单保护未拉黑 / added=新加入 / exists=已在本群黑名单（不覆盖原理由）
  autoBlackAdd(ctx: any, gid: string, uid: unknown, reason: string): 'off' | 'white' | 'added' | 'exists' {
    if (!hmdStore.autoBlackOn(ctx, gid)) return 'off';
    const id = gqTx.s(uid);
    if (!id) return 'off';
    const cur = hmdStore.lookup(ctx, gid, id);
    if (cur.groupBlack) return 'exists';
    if (hmdStore.effective(ctx, gid, id) === 'white') return 'white';
    const r = hmdStore.add(ctx, 'group', 'black', gid, [id], reason)[0];
    return r?.added ? 'added' : 'exists';
  },

  snapshot(ctx: any, gid: string): {
    globalOn: boolean; groupOn: boolean; autoBlack: boolean; active: boolean;
    global: ScopeData; group: ScopeData;
  } {
    const d = read(ctx);
    const g = d.groups[gqTx.s(gid)] || { on: false, autoBlack: false, black: [], white: [], reasons: {} };
    return {
      globalOn: d.globalOn,
      groupOn: g.on,
      autoBlack: g.autoBlack,
      active: d.globalOn || g.on,
      global: d.global,
      group: { black: g.black, white: g.white, reasons: g.reasons },
    };
  },

  lookup(ctx: any, gid: string, uid: unknown): {
    uid: string; status: HmdStatus;
    globalBlack: boolean; globalWhite: boolean; groupBlack: boolean; groupWhite: boolean;
    globalReason: string; groupReason: string;
  } {
    const id = gqTx.s(uid);
    const d = read(ctx);
    const g = d.groups[gqTx.s(gid)] || { on: false, autoBlack: false, black: [], white: [], reasons: {} };
    const globalBlack = d.global.black.includes(id);
    const globalWhite = d.global.white.includes(id);
    const groupBlack = g.black.includes(id);
    const groupWhite = g.white.includes(id);
    const status: HmdStatus = globalWhite ? 'white' : globalBlack ? 'black' : groupWhite ? 'white' : groupBlack ? 'black' : 'none';
    return {
      uid: id, status, globalBlack, globalWhite, groupBlack, groupWhite,
      globalReason: globalBlack ? (d.global.reasons[id] || '') : '',
      groupReason: groupBlack ? (g.reasons[id] || '') : '',
    };
  },

  add(ctx: any, scope: HmdScope, kind: HmdKind, gid: string, uids: string[], reason = ''): { uid: string; added: boolean; moved: boolean }[] {
    const list = (uids || []).map((x) => gqTx.s(x)).filter(Boolean);
    const why = gqTx.s(reason).slice(0, MAX_REASON);
    return edit(ctx, (d) => {
      const s = scopeOf(d, scope, gid);
      const out: { uid: string; added: boolean; moved: boolean }[] = [];
      for (const uid of list) {
        const mine = kind === 'black' ? s.black : s.white;
        const other = kind === 'black' ? s.white : s.black;
        if (mine.includes(uid)) {
          // 已存在：本次带了理由就顺手更新理由
          if (kind === 'black' && why) s.reasons[uid] = why;
          out.push({ uid, added: false, moved: false });
          continue;
        }
        mine.push(uid);
        const i = other.indexOf(uid);
        const moved = i >= 0;
        if (moved) other.splice(i, 1);
        if (kind === 'black') {
          if (why) s.reasons[uid] = why;
          else if (moved) delete s.reasons[uid];
        } else {
          delete s.reasons[uid];
        }
        out.push({ uid, added: true, moved });
      }
      return out;
    });
  },

  remove(ctx: any, scope: HmdScope, kind: HmdKind, gid: string, uids: string[]): { uid: string; removed: boolean }[] {
    const list = (uids || []).map((x) => gqTx.s(x)).filter(Boolean);
    return edit(ctx, (d) => {
      const s = scopeOf(d, scope, gid);
      const out: { uid: string; removed: boolean }[] = [];
      for (const uid of list) {
        const mine = kind === 'black' ? s.black : s.white;
        const i = mine.indexOf(uid);
        if (i < 0) { out.push({ uid, removed: false }); continue; }
        mine.splice(i, 1);
        if (kind === 'black') delete s.reasons[uid];
        out.push({ uid, removed: true });
      }
      return out;
    });
  },

  clear(ctx: any, scope: HmdScope, kind: HmdKind, gid: string): number {
    return edit(ctx, (d) => {
      const s = scopeOf(d, scope, gid);
      const n = (kind === 'black' ? s.black : s.white).length;
      if (kind === 'black') { s.black = []; s.reasons = {}; }
      else s.white = [];
      return n;
    });
  },
};
