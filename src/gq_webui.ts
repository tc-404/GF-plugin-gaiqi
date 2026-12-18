// gq_webui: 插件 WebUI 后台接口。按群 ID 读取/保存各功能的本地配置。
import fs from 'node:fs';
import path from 'node:path';
import { yzStore } from './gq_yz/yz_store.ts';
import { gqStore } from './gq_util/gq_store.ts';
import { gqNotify } from './gq_core/gq_notify.ts';
import { gqSpjx } from './gq_core/gq_spjx.ts';
import { gqSpam } from './gq_core/gq_spam.ts';
import { gqForbid } from './gq_core/gq_forbid.ts';
import { gqWjgl } from './gq_core/gq_wjgl.ts';
import { hmdStore } from './gq_hbmd/hmd_store.ts';

const DEF_GID = '__webui_defaults__';
const PLATFORM_KEYS = ['blbl', 'dy', 'xhs', 'ks', 'toutiao', 'tt', 'x', 'tg'];
const SECTIONS = ['yz', 'rqsh', 'notify', 'spjx', 'spam', 'forbid', 'wjgl', 'hbmd'];

const bool = (v: unknown, d = false): boolean => (typeof v === 'boolean' ? v : d);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const lines = (v: unknown): string[] => {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const raw of v) {
    if (typeof raw !== 'string') continue;
    const s = raw.trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
};
const int = (v: unknown, d: number, min: number, max: number): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return d;
  return Math.min(max, Math.max(min, Math.round(n)));
};
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => {
  const s = String(v ?? '');
  return (list as readonly string[]).includes(s) ? (s as T) : d;
};
const gidOf = (v: unknown): string => String(v ?? '').trim().slice(0, 128);
const appIdOf = (ctx: any): string => {
  let app = String(ctx?.frameworkEnv?.appId || ctx?.frameworkEnv?.botAppId || '').trim();
  if (app) return app;
  const root = String(ctx?.frameworkEnv?.projectRoot || '').trim();
  if (!root) return '';
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(root, 'data', 'connections.json'), 'utf8'));
    const conn = (cfg?.connections || []).find((c: any) => c?.type === 'qq_official' && c?.enable);
    return String(conn?.appId || '').trim();
  } catch { return ''; }
};
const reasonsOf = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, val] of Object.entries(v)) {
    const key = k.trim();
    const why = typeof val === 'string' ? val.trim() : '';
    if (key && why) out[key] = why;
  }
  return out;
};

function loadSections(ctx: any, gid: string): any {
  const yz = yzStore.getCfg(ctx, gid);
  const rqsh = gqStore.get(ctx, gid);
  const notify = gqNotify.getCfg(ctx, gid);
  const spjx = gqSpjx.getCfg(ctx, gid);
  const spam = gqSpam.getCfg(ctx, gid);
  const forbid = gqForbid.getCfg(ctx, gid);
  const wjgl = gqWjgl.getCfg(ctx, gid);
  const hbmd = hmdStore.snapshot(ctx, gid);
  return {
    yz: {
      on: yz.on, mode: yz.mode, ext: yz.ext, tries: yz.tries, timeout: yz.timeout,
      failPunish: yz.failPunish, timeoutPunish: yz.timeoutPunish, muteMin: yz.muteMin,
      exemptAllShut: yz.exemptAllShut,
    },
    rqsh: {
      on: !!rqsh.on, mode: rqsh.mode, fail: rqsh.fail, len: Number(rqsh.len) || 0,
      daily: Number(rqsh.daily) || 0, ans: Array.isArray(rqsh.ans) ? rqsh.ans : [],
      fuzzy: Array.isArray(rqsh.fuzzy) ? rqsh.fuzzy : [], filters: Array.isArray(rqsh.filters) ? rqsh.filters : [],
    },
    notify: { join: notify.join, leave: notify.leave, joinText: notify.joinText, leaveText: notify.leaveText },
    spjx: {
      on: spjx.on,
      platforms: Object.fromEntries(PLATFORM_KEYS.map((k) => [k, spjx.platforms?.[k] === true])),
      pdf: spjx.pdf, audio: spjx.audio, bigVideo: spjx.bigVideo,
    },
    spam: {
      on: spam.on, shortSec: spam.shortSec, shortCount: spam.shortCount,
      longSec: spam.longSec, longCount: spam.longCount,
      mute: spam.mute, muteSec: spam.muteSec, revoke: spam.revoke, notify: spam.notify,
    },
    forbid: {
      on: forbid.on, image: forbid.image, stickerStatic: forbid.stickerStatic,
      stickerGif: forbid.stickerGif, stickerBig: forbid.stickerBig, emoji: forbid.emoji,
      video: forbid.video, record: forbid.record, card: forbid.card, forward: forbid.forward,
      mode: forbid.mode, muteSec: forbid.muteSec,
    },
    wjgl: { on: wjgl.on, mode: wjgl.mode, muteSec: wjgl.muteSec, fuzzy: wjgl.fuzzy, exact: wjgl.exact },
    hbmd: {
      on: hbmd.groupOn, autoBlack: hbmd.autoBlack,
      black: hbmd.group.black, white: hbmd.group.white, reasons: hbmd.group.reasons,
    },
  };
}

function saveSection(ctx: any, gid: string, section: string, raw: any): void {
  const d = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  switch (section) {
    case 'yz':
      yzStore.editCfg(ctx, gid, (c) => {
        c.on = bool(d.on);
        c.mode = oneOf(d.mode, ['随机数字', '随机算式', '随机字母'], '随机数字');
        c.ext = oneOf(d.ext, ['初始模式', '蓝字交互', '禁言按钮'], '蓝字交互');
        c.tries = int(d.tries, 5, 1, 999);
        c.timeout = int(d.timeout, 300, 10, 86400);
        c.failPunish = oneOf(d.failPunish, ['踢出', '禁言', '通报'], '踢出');
        c.timeoutPunish = oneOf(d.timeoutPunish, ['踢出', '禁言', '通报'], '踢出');
        c.muteMin = int(d.muteMin, 60, 1, 43200);
        c.exemptAllShut = bool(d.exemptAllShut, true);
      });
      return;
    case 'rqsh':
      gqStore.edit(ctx, gid, (r) => {
        r.on = bool(d.on);
        r.mode = d.mode === '答案' ? '答案' : '字数';
        r.fail = oneOf(d.fail, ['拒绝', '拉黑', '人工'], '拒绝');
        r.len = int(d.len, 0, 0, 100000);
        r.daily = int(d.daily, 0, 0, 100000);
        r.ans = lines(d.ans);
        r.fuzzy = lines(d.fuzzy);
        r.filters = lines(d.filters);
        return '';
      });
      return;
    case 'notify':
      gqNotify.editCfg(ctx, gid, (c) => {
        c.join = bool(d.join);
        c.leave = bool(d.leave);
        if (typeof d.joinText === 'string') c.joinText = d.joinText.replace(/\r\n/g, '\n');
        if (typeof d.leaveText === 'string') c.leaveText = d.leaveText.replace(/\r\n/g, '\n');
      });
      return;
    case 'spjx':
      gqSpjx.editCfg(ctx, gid, (c) => {
        c.on = bool(d.on);
        c.pdf = bool(d.pdf);
        c.audio = bool(d.audio);
        c.bigVideo = d.bigVideo === 'file' ? 'file' : 'link';
        const p = d.platforms && typeof d.platforms === 'object' ? d.platforms : {};
        for (const k of PLATFORM_KEYS) c.platforms[k] = p[k] === true;
        return '';
      });
      return;
    case 'spam':
      gqSpam.editCfg(ctx, gid, (c) => {
        c.on = bool(d.on);
        c.shortSec = int(d.shortSec, 10, 1, 60);
        c.shortCount = int(d.shortCount, 6, 2, 20);
        c.longSec = int(d.longSec, 60, 30, 300);
        c.longCount = int(d.longCount, 12, 5, 60);
        c.mute = bool(d.mute, true);
        c.muteSec = int(d.muteSec, 600, 60, 86400);
        c.revoke = bool(d.revoke, true);
        c.notify = bool(d.notify);
      });
      return;
    case 'forbid':
      gqForbid.editCfg(ctx, gid, (c) => {
        c.on = bool(d.on);
        c.image = bool(d.image);
        c.stickerStatic = bool(d.stickerStatic);
        c.stickerGif = bool(d.stickerGif);
        c.stickerBig = bool(d.stickerBig);
        c.emoji = bool(d.emoji);
        c.video = bool(d.video);
        c.record = bool(d.record);
        c.card = bool(d.card);
        c.forward = bool(d.forward);
        c.mode = oneOf(d.mode, ['撤回', '禁言', '撤回+禁言'], '撤回');
        c.muteSec = int(d.muteSec, 600, 60, 86400);
      });
      return;
    case 'wjgl':
      gqWjgl.editCfg(ctx, gid, (c) => {
        c.on = bool(d.on);
        c.mode = oneOf(d.mode, ['撤回', '禁言', '撤回+禁言'], '撤回');
        c.muteSec = int(d.muteSec, 600, 60, 86400);
        c.fuzzy = lines(d.fuzzy);
        c.exact = lines(d.exact);
      });
      return;
    case 'hbmd':
      hmdStore.saveGroup(ctx, gid, {
        on: bool(d.on),
        autoBlack: bool(d.autoBlack),
        black: lines(d.black),
        white: lines(d.white),
        reasons: reasonsOf(d.reasons),
      });
      return;
    default:
      throw new Error('unknown section');
  }
}

export const gqWebui = {
  sections: SECTIONS,

  copyFile(ctx: any, section: string): string {
    const root = String(ctx?.dataPath || '').trim();
    if (!root) throw new Error('dataPath missing');
    return path.join(root, `webui_copy_${section}.json`);
  },

  copy(ctx: any, gidRaw: unknown, section: string, dataOverride?: any): void {
    const gid = gidOf(gidRaw);
    if (!gid) throw new Error('gid required');
    if (!SECTIONS.includes(section)) throw new Error('unknown section');
    const data = dataOverride !== undefined ? dataOverride : loadSections(ctx, gid)[section];
    if (data === undefined || data === null || typeof data !== 'object') throw new Error('unknown section');
    const file = gqWebui.copyFile(ctx, section);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ gid, data }), 'utf8');
  },

  paste(ctx: any, section: string): any {
    if (!SECTIONS.includes(section)) throw new Error('unknown section');
    const file = gqWebui.copyFile(ctx, section);
    if (!fs.existsSync(file)) throw new Error('clipboard empty');
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!v || typeof v !== 'object' || v.data === undefined) throw new Error('clipboard invalid');
    return v.data;
  },

  hasClipboard(ctx: any, section: string): boolean {
    if (!SECTIONS.includes(section)) return false;
    try {
      const file = gqWebui.copyFile(ctx, section);
      if (!fs.existsSync(file) || fs.statSync(file).size === 0) return false;
      const v = JSON.parse(fs.readFileSync(file, 'utf8'));
      return !!(v && typeof v === 'object' && v.data && typeof v.data === 'object' && Object.keys(v.data).length > 0);
    } catch { return false; }
  },

  clearClipboards(ctx: any): void {
    for (const section of SECTIONS) {
      try {
        const file = gqWebui.copyFile(ctx, section);
        fs.rmSync(file, { force: true });
      } catch { /* 单个文件删不掉不影响其他类型 */ }
    }
  },

  state(ctx: any, gidRaw: unknown): { gid: string; appId: string; sections: any; defaults: any; clipboards: Record<string, boolean> } {
    const gid = gidOf(gidRaw);
    const defaults = loadSections(ctx, DEF_GID);
    return {
      gid,
      appId: appIdOf(ctx),
      sections: gid ? loadSections(ctx, gid) : defaults,
      defaults,
      clipboards: Object.fromEntries(SECTIONS.map((s) => [s, gqWebui.hasClipboard(ctx, s)])),
    };
  },

  save(ctx: any, gidRaw: unknown, section: string, data: any): boolean {
    const gid = gidOf(gidRaw);
    if (!gid) throw new Error('gid required');
    if (!SECTIONS.includes(section)) throw new Error('unknown section');
    saveSection(ctx, gid, section, data);
    return true;
  },
};

export function registerWebUi(ctx: any): void {
  const router = ctx?.router;
  if (!router) return;
  router.page?.({
    path: 'admin',
    title: '钙妻',
    htmlFile: 'webui/admin.html',
  });
  router.get?.('/state', (req: any, res: any) => {
    try {
      const q = req?.query || {};
      const gid = Array.isArray(q.gid) ? q.gid[0] : q.gid;
      res.status(200).json({ code: 0, data: gqWebui.state(ctx, gid) });
    } catch (e: any) {
      res.status(400).json({ code: -1, message: String(e?.message || e) });
    }
  });
  router.post?.('/save', (req: any, res: any) => {
    try {
      const body = req?.body && typeof req.body === 'object' ? req.body : {};
      const section = String(body.section || '');
      gqWebui.save(ctx, body.gid, section, body.data);
      res.status(200).json({ code: 0, data: { section } });
    } catch (e: any) {
      res.status(400).json({ code: -1, message: String(e?.message || e) });
    }
  });
  router.post?.('/copy', (req: any, res: any) => {
    try {
      const body = req?.body && typeof req.body === 'object' ? req.body : {};
      const section = String(body.section || '');
      gqWebui.copy(ctx, body.gid, section, body.data);
      res.status(200).json({ code: 0, data: { section } });
    } catch (e: any) {
      res.status(400).json({ code: -1, message: String(e?.message || e) });
    }
  });
  router.get?.('/clipboard', (req: any, res: any) => {
    try {
      const q = req?.query || {};
      const raw = Array.isArray(q.section) ? q.section[0] : q.section;
      const data = gqWebui.paste(ctx, String(raw || ''));
      res.status(200).json({ code: 0, data });
    } catch (e: any) {
      res.status(400).json({ code: -1, message: String(e?.message || e) });
    }
  });
}
