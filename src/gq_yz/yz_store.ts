// yz_store: 入群验证配置与会话，按群隔离，落在宿主 dataPath
import path from 'node:path';
import { gqJson } from '../gq_util/gq_json.ts';

export type gqYzCfg = {
  on: boolean; mode: string; ext: string; tries: number; timeout: number;
  failPunish: string; timeoutPunish: string; muteMin: number; exemptAllShut: boolean;
};

export type gqYzSession = {
  gid: string; uid: string; jid: string; token: string;
  answer: string; question: string; options: string[];
  mode: string; ext: string; tries: number; used: number;
  expireAt: number; msgId: string; muted: boolean; name?: string;
  /** 过半提醒的时间点；老会话没有这个字段，视为不发提醒 */
  nudgeAt?: number;
  /** 提醒只发一次 */
  nudged?: boolean;
  /** 入群事件上报的 Unix 秒，给进退通知的 [进群时间] 用 */
  joinAt?: number;
};

type gqYzData = { groups: Record<string, any>; sessions: Record<string, any> };

const gqYzDef = (): gqYzCfg => ({
  on: false, mode: '随机数字', ext: '蓝字交互', tries: 5, timeout: 300,
  failPunish: '踢出', timeoutPunish: '踢出', muteMin: 60, exemptAllShut: true,
});

const file = (ctx: any): string => {
  const root = String(ctx?.dataPath || '').trim();
  return root ? path.join(root, 'rqyz.json') : '';
};

const read = (ctx: any): gqYzData => {
  const v = gqJson.read<any>(file(ctx), () => ({})) || {};
  return { groups: v.groups && typeof v.groups === 'object' ? v.groups : {}, sessions: v.sessions && typeof v.sessions === 'object' ? v.sessions : {} };
};

const write = (ctx: any, data: gqYzData): void => {
  gqJson.write(file(ctx), data);
};

const fixCfg = (v: any): gqYzCfg => {
  const d = gqYzDef();
  const o = v && typeof v === 'object' ? v : {};
  const mode = ['随机数字', '随机算式', '随机字母'].includes(String(o.mode)) ? String(o.mode) : d.mode;
  const ext = ['初始模式', '蓝字交互', '禁言按钮'].includes(String(o.ext)) ? String(o.ext) : d.ext;
  const punish = (v: any, fallback: string): string => ['踢出', '禁言', '通报'].includes(String(v)) ? String(v) : fallback;
  const tries = Math.max(1, Number(o.tries) || d.tries);
  const timeout = Math.max(10, Number(o.timeout) || d.timeout);
  const muteMin = Math.max(1, Number(o.muteMin) || d.muteMin);
  return {
    on: o.on === true || o.on === '开',
    mode, ext, tries, timeout,
    failPunish: punish(o.failPunish, d.failPunish),
    timeoutPunish: punish(o.timeoutPunish, d.timeoutPunish),
    muteMin,
    exemptAllShut: o.exemptAllShut !== false,
  };
};

// 缓存里存的是共享对象，进出都拷贝一份：调用方改字段不会绕过 setSession 直接改到缓存
const clone = (v: any): gqYzSession => ({ ...v, options: Array.isArray(v.options) ? [...v.options] : [] });

export const yzStore = {
  def: gqYzDef,

  getCfg(ctx: any, gid: string): gqYzCfg {
    return fixCfg(read(ctx).groups[gid]);
  },

  editCfg(ctx: any, gid: string, fn: (c: gqYzCfg) => void): gqYzCfg {
    const data = read(ctx);
    const cfg = fixCfg(data.groups[gid]);
    fn(cfg);
    data.groups[gid] = cfg;
    write(ctx, data);
    return cfg;
  },

  key(gid: string, uid: string): string { return gid + ':' + uid; },

  getSession(ctx: any, gid: string, uid: string): gqYzSession | null {
    const v = read(ctx).sessions[yzStore.key(gid, uid)];
    return v && typeof v === 'object' ? clone(v) : null;
  },

  setSession(ctx: any, s: gqYzSession): void {
    const data = read(ctx);
    data.sessions[yzStore.key(s.gid, s.uid)] = clone(s);
    write(ctx, data);
  },

  delSession(ctx: any, gid: string, uid: string): void {
    const data = read(ctx);
    delete data.sessions[yzStore.key(gid, uid)];
    write(ctx, data);
  },

  // 全部作废，不撤回、不解禁——重启走这里
  clearSessions(ctx: any): void {
    const data = read(ctx);
    data.sessions = {};
    write(ctx, data);
  },

  sessions(ctx: any): gqYzSession[] {
    const v = read(ctx).sessions;
    return Object.keys(v).map((k) => v[k]).filter((x: any) => x && typeof x === 'object').map(clone);
  },

  findToken(ctx: any, token: string): gqYzSession | null {
    return yzStore.sessions(ctx).find((s) => String(s.token) === token) || null;
  },
};
