// gq_forbid: 禁发管理，参考 MKbot 的禁发类型 + 违禁共用处理方式
// 五类：图片 / 视频 / 语音 / 卡片 / 合并转发；命中后按 撤回 / 禁言 / 撤回+禁言 处理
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

type Mode = '撤回' | '禁言' | '撤回+禁言';
type ForbidCfg = {
  on: boolean;
  image: boolean; stickerStatic: boolean; stickerGif: boolean; stickerBig: boolean; emoji: boolean;
  video: boolean; record: boolean; card: boolean; forward: boolean;
  mode: Mode; muteSec: number;
};
const DEF: ForbidCfg = {
  on: false,
  image: false, stickerStatic: false, stickerGif: false, stickerBig: false, emoji: false,
  video: false, record: false, card: false, forward: false,
  mode: '撤回', muteSec: 600,
};
const TYPES: [keyof ForbidCfg, string, string][] = [
  ['image', '图片', '图片'],
  ['stickerStatic', '静态表情', '静表'],
  ['stickerGif', '动态表情', '动表'],
  ['stickerBig', '大表情', '大表情'],
  ['emoji', '小表情', '小表情'],
  ['video', '视频', '视频'],
  ['record', '语音', '语音'],
  ['card', '卡片', '卡片'],
  ['forward', '合并转发', '转发'],
];
// 菜单按名称字数升序，短的在前；同字数保持原顺序
const MENU_TYPES = TYPES.map((t, i) => [t, i] as const)
  .sort((a, b) => a[0][1].length - b[0][1].length || a[1] - b[1])
  .map(([t]) => t);
const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));
const num = (v: unknown, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const fixCfg = (v: any): ForbidCfg => {
  const o = v && typeof v === 'object' ? v : {};
  const mode = o.mode === '禁言' || o.mode === '撤回+禁言' ? o.mode : '撤回';
  return {
    on: o.on === true || o.on === '开',
    image: o.image === true || o.image === '开',
    stickerStatic: o.stickerStatic === true || o.stickerStatic === '开',
    stickerGif: o.stickerGif === true || o.stickerGif === '开',
    stickerBig: o.stickerBig === true || o.stickerBig === '开',
    emoji: o.emoji === true || o.emoji === '开',
    video: o.video === true || o.video === '开',
    record: o.record === true || o.record === '开',
    card: o.card === true || o.card === '开',
    forward: o.forward === true || o.forward === '开',
    mode,
    muteSec: clamp(num(o.muteSec, DEF.muteSec), 60, 86400),
  };
};
const file = (ctx: any): string => {
  const root = String(ctx?.dataPath || '').trim();
  return root ? path.join(root, 'forbid.json') : '';
};
const read = (ctx: any): Record<string, any> => {
  const v = gqJson.read<any>(file(ctx), () => ({}));
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};
const write = (ctx: any, data: Record<string, any>): void => {
  gqJson.write(file(ctx), data);
};

const ln = (label: string, cmd: string): string => gqTx.link(label, 'jf' + cmd);
const mark = (on: boolean): string => (on ? '🟢' : '🔴');
const MENU_MOD = 'forbid';

// 功能介绍：代码块列全指令和各类判定特征，类型与处理方式分开说
const manualText = (): string => {
  const cmds: [string, string][] = [
    ['jf', '查看菜单'],
    ['jf开关开 / jf开关关', '开关禁发管理'],
    ['jf图片开 / jf图片关', '开关禁发普通图片'],
    ['jf静表开 / jf静表关', '开关禁发静态图片表情'],
    ['jf动表开 / jf动表关', '开关禁发动态图片表情'],
    ['jf大表情开 / jf大表情关', '开关禁发新版表情'],
    ['jf小表情开 / jf小表情关', '开关禁发经典黄脸'],
    ['jf视频开 / jf视频关', '开关禁发视频'],
    ['jf语音开 / jf语音关', '开关禁发语音'],
    ['jf卡片开 / jf卡片关', '开关禁发结构化卡片'],
    ['jf转发开 / jf转发关', '开关禁发合并转发'],
    ['jf方式切换', '轮换撤回/禁言/撤回+禁言'],
    ['jf禁言 分钟', '设置禁言时长'],
    ['jf重置', '恢复默认配置'],
    ['jf功能介绍', '本页'],
  ];
  const types: [string, string][] = [
    ['图片', 'image/* 附件，且没有 faceType=6'],
    ['静态表情', 'faceType=6 + image/jpeg 或 image/png'],
    ['动态表情', 'faceType=6 + image/gif'],
    ['大表情', 'faceType=3 或 4，新版表情'],
    ['小表情', 'faceType=1，经典黄脸'],
    ['视频', 'video/* 附件'],
    ['语音', 'voice 或 audio/* 附件'],
    ['卡片', 'message_type=3 或 ark_data'],
    ['合并转发', 'message_type=102'],
  ];
  const body = [
    '【指令】',
    ...gqUi.cols(cmds, 2),
    '',
    '【禁发类型】',
    ...gqUi.cols(types, 2),
    '',
    '【处理方式】',
    '撤回 / 禁言 / 撤回+禁言，默认撤回；禁言默认 10 分钟',
    'jf方式撤回、jf方式禁言、jf方式全处理 可直接指定',
    '',
    '【说明】',
    '管理员、群主和机器人自身不处理；机器人须是本群管理员。',
    '图片/视频/语音/卡片/合并转发只看结构化字段；表情的 faceType 只能从正文标记读取。',
    'quote 消息会递归检查里面的内容和附件。',
  ];
  return [gqUi.h2('禁发管理 · 功能介绍'), '', '```text', body.join('\n'), '```'].join('\n');
};
const toggle = (on: boolean, name: string): string => ln(mark(on), name + (on ? '关' : '开'));

// QQ 官方事件的结构化类型识别：只看 message_type / ark_data / attachments，不读 content。
// 0=普通文本 3=结构化卡片 101=并行消息 102=聊天记录 103=引用消息
const detect = (ev: any): string[] => {
  const hit = new Set<string>();
  const seen = new WeakSet<object>();
  const scan = (node: any, depth = 0): void => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const el of node) scan(el, depth + 1);
      return;
    }
    const mt = Number(node.message_type ?? 0);
    if (mt === 3 || node.ark_data) hit.add('card');
    if (mt === 102) hit.add('forward');
    // 官方事件没有单独的 faceType 字段，只能从 content 里的 <faceType=N> 取。
    // 1=经典黄脸小表情（小表情）；3=新版小表情；4=新版大表情（ext=表情名）；
    // 两者都归「大表情」开关；6=图片表情（jpeg/png 静态、gif 动态）
    const faces = [...String(node.content ?? '').matchAll(/<faceType=(\d+)/g)]
      .map((m) => Number(m[1]));
    if (faces.includes(1)) hit.add('emoji');
    if (faces.includes(3) || faces.includes(4)) hit.add('stickerBig');
    const bigFace = faces.includes(6);
    const atts = Array.isArray(node.attachments) ? node.attachments : [];
    for (const a of atts) {
      const ct = String(a?.content_type ?? '').toLowerCase();
      const fn = String(a?.filename ?? '').toLowerCase();
      if (ct.startsWith('image/')) {
        if (bigFace) {
          if (ct === 'image/gif') hit.add('stickerGif');
          else hit.add('stickerStatic');
        } else {
          hit.add('image');
        }
      } else if (ct.startsWith('video/')) hit.add('video');
      else if (ct === 'voice' || ct.startsWith('audio/') || /\.(amr|mp3|wav|silk)$/.test(fn)) hit.add('record');
    }
    // 引用 / 合并转发 / 并行消息在各版本里字段名不统一（quote、message_reference、
    // referenced_message、msg_elements……），白名单必漏；所有子对象一律往下钻
    for (const v of Object.values(node)) {
      if (v && typeof v === 'object') scan(v, depth + 1);
    }
  };
  scan(ev);
  return [...hit];
};

export const gqForbid = {
  getCfg(ctx: any, gid: string): ForbidCfg {
    return fixCfg(read(ctx)[String(gid || '__default__')]);
  },

  editCfg(ctx: any, gid: string, fn: (c: ForbidCfg) => void): ForbidCfg {
    const data = read(ctx);
    const k = String(gid || '__default__');
    const c = fixCfg(data[k]);
    fn(c);
    data[k] = c;
    write(ctx, data);
    return c;
  },

  menu(ctx: any, gid: string): string {
    const c = gqForbid.getCfg(ctx, gid);
    return gqUi.join([
      gqUi.h2('禁发管理'),
      '',
      '> 点击圆点开关，命中后按下方处理方式执行',
      '', gqUi.hr, '',
      `**总开关** ${toggle(c.on, '开关')}`,
      '',
      ...MENU_TYPES.map(([field, label, cmd]) => `**${label}** ${toggle(Boolean(c[field]), cmd)}`),
      '', gqUi.hr, '',
      `**处理方式** 🟢 ${c.mode} ${ln('切换', '方式切换')}`,
      `**禁言时长** ${Math.round(c.muteSec / 60)} 分钟 ${ln('设置', `禁言 ${Math.round(c.muteSec / 60)}`)}`,
      '', gqUi.hr, '',
      `${ln('恢复默认', '重置')} ${ln('功能介绍', '功能介绍')}`,
    ]);
  },

  async showMenu(ctx: any, gid: string): Promise<void> {
    const old = gqMenuId.get(ctx, MENU_MOD, gid);
    const res = await gqSend.md(ctx, gid, gqForbid.menu(ctx, gid));
    const id = gqSend.id(res);
    if (!id) return;
    gqMenuId.set(ctx, MENU_MOD, gid, id);
    if (old && old !== id) await gqSend.recall(ctx, gid, old);
  },

  async refreshMenu(ctx: any, gid: string): Promise<void> {
    await gqForbid.showMenu(ctx, gid);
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
    let body = '';
    let matched = false;
    if (/^jf/i.test(raw)) { matched = true; body = raw.slice(2).replace(/^[\t :：]*/, ''); }
    else if (/^查看禁发管理$/.test(raw)) { matched = true; body = '菜单'; }
    else {
      const alias = raw.match(/^(开启|关闭)禁发(图片|静态表情|动态表情|大表情|小表情|视频|语音|卡片|合并转发)$/);
      if (alias) {
        const found = TYPES.find(([, label]) => label === alias[2]);
        if (found) { matched = true; body = `${found[2]}${alias[1] === '开启' ? '开' : '关'}`; }
      }
    }
    if (!matched) return false;
    if (!body) body = '菜单';
    const compact = body.replace(/\s+/g, '');
    const parts = body.trim().split(/\s+/).filter(Boolean);
    const reply = (s: string): Promise<void> => gqSend.md(ctx, gid, s);
    const refresh = async (): Promise<void> => gqForbid.refreshMenu(ctx, gid);
    const canRead = gqPerm.canRead(ctx, ev);
    const canManage = gqPerm.canManage(ctx, ev);

    if (!compact || compact === '菜单') { if (!canRead) return true; await refresh(); return true; }
    if (compact === '功能介绍') {
      if (!canRead) return true;
      await gqSend.md(ctx, gid, manualText());
      return true;
    }
    // 以下全是改配置的写指令：普通成员可看菜单/功能介绍，不能改
    if (!canManage) return true;
    if (compact === '开关开' || compact === '开关关') {
      gqForbid.editCfg(ctx, gid, (c) => { c.on = compact.endsWith('开'); });
      await refresh(); return true;
    }
    for (const [field, label, cmd] of TYPES) {
      if (compact === cmd + '开' || compact === cmd + '关') {
        const on = compact.endsWith('开');
        gqForbid.editCfg(ctx, gid, (c) => { (c as any)[field] = on; });
        await refresh();
        return true;
      }
    }
    if (compact === '方式切换') {
      const order: Mode[] = ['撤回', '禁言', '撤回+禁言'];
      gqForbid.editCfg(ctx, gid, (c) => {
        c.mode = order[(order.indexOf(c.mode) + 1) % order.length] ?? '撤回';
      });
      await refresh(); return true;
    }
    if (compact === '方式撤回' || compact === '方式禁言' || compact === '方式全处理') {
      const mode: Mode = compact === '方式撤回' ? '撤回' : compact === '方式禁言' ? '禁言' : '撤回+禁言';
      gqForbid.editCfg(ctx, gid, (c) => { c.mode = mode; });
      await refresh(); return true;
    }
    if (compact.startsWith('禁言') && parts.length === 2) {
      const min = clamp(num(parts[1], 10), 1, 1440);
      gqForbid.editCfg(ctx, gid, (c) => { c.muteSec = min * 60; });
      await refresh(); return true;
    }
    if (compact === '重置') {
      gqForbid.editCfg(ctx, gid, (c) => Object.assign(c, DEF));
      await refresh(); return true;
    }
    await reply('✕ 没有这个指令 · 发 jf 看菜单');
    return true;
  },

  // 命中禁发类型则按处理方式处置，返回 true 表示中止后续处理
  async check(ctx: any, ev: any): Promise<boolean> {
    if (!ev) return false;
    const t = String(ev.t ?? '');
    if (t !== 'GROUP_AT_MESSAGE_CREATE' && t !== 'GROUP_MESSAGE_CREATE') return false;
    if (ev.author?.bot === true) return false;
    const gid = gqTx.s(ev?.group_openid);
    const uid = gqTx.s(ev?.author?.member_openid);
    if (!gid || !uid) return false;
    // 白名单豁免：黑白名单生效时白名单成员不参与禁发检测
    if (hmdStore.effective(ctx, gid, uid) === 'white') return false;
    // 入群验证优先：待验成员的消息不参与禁发检测
    if (yzStore.getSession(ctx, gid, uid)) return false;
    const cfg = gqForbid.getCfg(ctx, gid);
    if (!cfg.on) return false;
    const role = String(ev?.author?.member_role ?? '');
    if (role === 'admin' || role === 'owner' || role === 'bot') return false;
    const hits = detect(ev).filter((k) => Boolean((cfg as any)[k]));
    if (!hits.length) return false;
    if (!await yzApi.isAdmin(ctx, gid)) return false;

    if (cfg.mode === '撤回' || cfg.mode === '撤回+禁言') await gqSend.recall(ctx, gid, gqTx.s(ev.id));
    if (cfg.mode === '禁言' || cfg.mode === '撤回+禁言') await yzApi.mute(ctx, gid, uid, cfg.muteSec * 1000);
    return true;
  },
};
