// gq_wjgl: 违禁管理，参考 MKbot 违禁词系统：
// 本群维护模糊词库（子串包含即命中）与精准词库（整段完全相等才命中），
// 命中后按 撤回 / 禁言 / 撤回+禁言 处置；管理员、群主、最高管理员、机器人自身与白名单豁免。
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
type WjglCfg = {
  on: boolean;
  mode: Mode;
  muteSec: number;
  fuzzy: string[];
  exact: string[];
};
const DEF: WjglCfg = { on: false, mode: '撤回', muteSec: 600, fuzzy: [], exact: [] };
const MOD = 'wjgl';

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));
const num = (v: unknown, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const words = (v: unknown): string[] => {
  const arr = Array.isArray(v) ? v : [];
  const out: string[] = [];
  for (const raw of arr) {
    if (typeof raw !== 'string') continue;
    const w = raw.trim();
    if (w && !out.includes(w)) out.push(w);
  }
  return out;
};
const fixCfg = (v: any): WjglCfg => {
  const o = v && typeof v === 'object' ? v : {};
  const mode = o.mode === '禁言' || o.mode === '撤回+禁言' ? o.mode : '撤回';
  return {
    on: o.on === true || o.on === '开',
    mode,
    muteSec: clamp(num(o.muteSec, DEF.muteSec), 60, 86400),
    fuzzy: words(o.fuzzy),
    exact: words(o.exact),
  };
};
const file = (ctx: any): string => {
  const root = String(ctx?.dataPath || '').trim();
  return root ? path.join(root, 'wjgl.json') : '';
};
const read = (ctx: any): Record<string, any> => {
  const v = gqJson.read<any>(file(ctx), () => ({}));
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};
const write = (ctx: any, data: Record<string, any>): void => {
  gqJson.write(file(ctx), data);
};

const ln = (label: string, cmd: string): string => gqTx.link(label, 'wjgl' + cmd);
const mark = (on: boolean): string => (on ? '🟢' : '🔴');

const manualText = (): string => {
  const cmds: [string, string][] = [
    ['wjgl', '查看菜单'],
    ['wjgl开关开 / wjgl开关关', '开关违禁检测'],
    ['wjgl添加模糊 <词>', '加入模糊词库（包含即命中）'],
    ['wjgl添加精准 <词>', '加入精准词库（整段相等才命中）'],
    ['wjgl删除模糊 <词>', '从模糊词库删除'],
    ['wjgl删除精准 <词>', '从精准词库删除'],
    ['wjgl清空模糊 / wjgl清空精准', '清空对应词库'],
    ['wjgl列表', '查看词库与当前处理方式'],
    ['wjgl方式切换', '轮换 撤回 / 禁言 / 撤回+禁言'],
    ['wjgl方式撤回 / 方式禁言 / 方式全处理', '直接指定处理方式'],
    ['wjgl禁言 <分钟>', '设置禁言时长，默认 10 分钟'],
    ['wjgl重置', '恢复默认配置'],
    ['wjgl功能介绍', '本页'],
  ];
  const body = [
    '【指令】',
    ...gqUi.cols(cmds, 2),
    '',
    '【说明】',
    '添加/删除也支持 wjgl添加违禁词、wjgl删除违禁词，默认操作模糊库。',
    '白名单生效时白名单成员不检测；管理员、群主、最高管理员和机器人自身也不处理。',
    '机器人须是本群管理员，身份高于发言者才会执行处置。',
    '命中后按当前处理方式静默撤回 / 禁言 / 撤回并禁言，不另行回复。',
  ];
  return [gqUi.h2('违禁管理 · 功能介绍'), '', '```text', body.join('\n'), '```'].join('\n');
};

export const gqWjgl = {
  getCfg(ctx: any, gid: string): WjglCfg {
    return fixCfg(read(ctx)[String(gid || '__default__')]);
  },

  editCfg(ctx: any, gid: string, fn: (c: WjglCfg) => void): WjglCfg {
    const data = read(ctx);
    const k = String(gid || '__default__');
    const c = fixCfg(data[k]);
    fn(c);
    data[k] = c;
    write(ctx, data);
    return c;
  },

  menu(ctx: any, gid: string): string {
    const c = gqWjgl.getCfg(ctx, gid);
    return gqUi.join([
      gqUi.h2(`违禁管理 · ${c.on ? '运行中' : '已关闭'}`),
      '',
      `**开关** ${ln(mark(c.on), c.on ? '开关关' : '开关开')}（${c.on ? '开启' : '关闭'}）`,
      '> 点击圆点开关；命中词库后按处理方式处置',
      '', gqUi.hr, '',
      `**处理方式**：🟢 ${c.mode} ${ln('切换', '方式切换')}`,
      `**禁言时长**：${Math.round(c.muteSec / 60)} 分钟 ${ln('设置', '禁言')}`,
      `**模糊词库**：${c.fuzzy.length} 个 · ${ln('新增', '添加模糊')} ${ln('列表', '列表')} ${ln('删除', '删除模糊')} ${ln('清空', '清空模糊')}`,
      `**精准词库**：${c.exact.length} 个 · ${ln('新增', '添加精准')} ${ln('列表', '列表')} ${ln('删除', '删除精准')} ${ln('清空', '清空精准')}`,
      '', gqUi.hr, '',
      `${ln('恢复默认', '重置')} · ${ln('功能介绍', '功能介绍')}`,
    ]);
  },

  list(ctx: any, gid: string): string {
    const c = gqWjgl.getCfg(ctx, gid);
    const out: string[] = [
      gqUi.h2(`违禁词列表 · 共 ${c.fuzzy.length + c.exact.length} 个`),
      '',
      `**处理方式**：${c.mode}`,
      `**禁言时长**：${Math.round(c.muteSec / 60)} 分钟`,
      '', gqUi.hr, '',
    ];
    const section = (title: string, arr: string[], delKey: string): void => {
      out.push(gqUi.b(`${title}· ${arr.length} 个`), '');
      if (!arr.length) out.push('暂无');
      else {
        for (const w of arr) {
          out.push(`- ${gqUi.c(w)} ${gqTx.link('🗑', `wjgl${delKey} ${w}`)}`);
        }
      }
      out.push('');
    };
    section('精准（完全匹配）', c.exact, '删除精准');
    section('模糊（包含匹配）', c.fuzzy, '删除模糊');
    return gqUi.join(out);
  },

  async showMenu(ctx: any, gid: string): Promise<void> {
    const old = gqMenuId.get(ctx, MOD, gid);
    const res = await gqSend.md(ctx, gid, gqWjgl.menu(ctx, gid));
    const id = gqSend.id(res);
    if (!id) return;
    gqMenuId.set(ctx, MOD, gid, id);
    if (old && old !== id) await gqSend.recall(ctx, gid, old);
  },

  async refreshMenu(ctx: any, gid: string): Promise<void> {
    await gqWjgl.showMenu(ctx, gid);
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
    if (!/^wjgl/i.test(raw)) return false;
    const body = raw.slice(4).replace(/^[\t :：]*/, '');
    const trimmed = body.trim();
    const compact = trimmed.replace(/\s+/g, '');
    const reply = (s: string): Promise<void> => gqSend.md(ctx, gid, s);
    const refresh = async (): Promise<void> => gqWjgl.refreshMenu(ctx, gid);
    const canRead = gqPerm.canRead(ctx, ev);
    const canManage = gqPerm.canManage(ctx, ev);

    if (!trimmed || compact === '菜单' || compact === '查看违禁管理') { if (!canRead) return true; await refresh(); return true; }
    if (compact === '功能介绍') { if (!canRead) return true; await reply(manualText()); return true; }
    if (compact === '列表' || compact === '词库' || compact === '违禁词' || compact === '违禁词列表') {
      if (!canManage) return true;
      await reply(gqWjgl.list(ctx, gid));
      return true;
    }
    // 以下全是改配置的写指令：普通成员可看菜单/功能介绍，不能改
    if (!canManage) return true;
    if (compact === '开关开' || compact === '开关关') {
      gqWjgl.editCfg(ctx, gid, (c) => { c.on = compact.endsWith('开'); });
      await refresh(); return true;
    }
    if (compact === '方式切换') {
      const order: Mode[] = ['撤回', '禁言', '撤回+禁言'];
      gqWjgl.editCfg(ctx, gid, (c) => {
        c.mode = order[(order.indexOf(c.mode) + 1) % order.length] ?? '撤回';
      });
      await refresh(); return true;
    }
    if (compact === '方式撤回' || compact === '方式禁言' || compact === '方式全处理') {
      const mode: Mode = compact === '方式撤回' ? '撤回' : compact === '方式禁言' ? '禁言' : '撤回+禁言';
      gqWjgl.editCfg(ctx, gid, (c) => { c.mode = mode; });
      await refresh(); return true;
    }
    if (compact.startsWith('禁言')) {
      const parts = trimmed.split(/\s+/).filter(Boolean);
      if (parts.length !== 2 || !/^\d+$/.test(parts[1])) {
        await reply('✕ 禁言时长 · 写分钟数，如 `wjgl禁言 10`');
        return true;
      }
      const min = clamp(num(parts[1], 10), 1, 1440);
      gqWjgl.editCfg(ctx, gid, (c) => { c.muteSec = min * 60; });
      await refresh(); return true;
    }
    if (compact === '重置') {
      gqWjgl.editCfg(ctx, gid, (c) => Object.assign(c, { ...DEF, fuzzy: [], exact: [] }));
      await refresh(); return true;
    }

    const scopeOf = (v: string | undefined): 'fuzzy' | 'exact' => (v === '精准' ? 'exact' : 'fuzzy');
    const scopeName = (scope: 'fuzzy' | 'exact'): string => (scope === 'exact' ? '精准词库' : '模糊词库');

    // 清空：清空模糊 / 清空精准 / 清空违禁词（默认模糊）
    const clearHit = trimmed.match(/^(?:清空|清除)(精准|模糊)?(?:违禁词|词)?$/);
    if (clearHit) {
      const scope = scopeOf(clearHit[1]);
      gqWjgl.editCfg(ctx, gid, (c) => { c[scope] = []; });
      await reply(`✓ 已清空${scopeName(scope)}`);
      return true;
    }

    // 添加 / 删除：添加[精准|模糊][违禁词] <内容>；不写精准/模糊默认模糊库
    const actHit = trimmed.match(/^(添加|新增|增加|删除|取消|减少)(精准|模糊)?(?:违禁词|词)?\s*([\s\S]*)$/);
    if (actHit) {
      const isAdd = actHit[1] === '添加' || actHit[1] === '新增' || actHit[1] === '增加';
      const scope = scopeOf(actHit[2]);
      const word = actHit[3].trim();
      const name = scopeName(scope);
      if (!word) {
        await reply(`✕ 要${isAdd ? '添加' : '删除'}的词不能为空 · 如 \`wjgl${isAdd ? '添加' : '删除'}${scope === 'exact' ? '精准' : '模糊'} 广告\``);
        return true;
      }
      if (isAdd) {
        const exists = gqWjgl.getCfg(ctx, gid)[scope].includes(word);
        if (exists) {
          await reply(`✕ ${name}里已经有 ${gqUi.c(word)} 了`);
          return true;
        }
        gqWjgl.editCfg(ctx, gid, (c) => { c[scope].push(word); });
        await reply(`✓ 已加入${name}：${gqUi.c(word)}`);
        return true;
      }
      const exists = gqWjgl.getCfg(ctx, gid)[scope].includes(word);
      if (!exists) {
        await reply(`✕ ${name}里没有 ${gqUi.c(word)}`);
        return true;
      }
      gqWjgl.editCfg(ctx, gid, (c) => { c[scope] = c[scope].filter((x) => x !== word); });
      await reply(`✓ 已从${name}删除：${gqUi.c(word)}`);
      return true;
    }

    await reply('✕ 没有这个指令 · 发 wjgl 看菜单');
    return true;
  },

  // 热路径：命中词库并按处理方式处置后返回 true，中止后续指令处理
  async check(ctx: any, ev: any): Promise<boolean> {
    if (!ev) return false;
    const t = String(ev.t ?? '');
    if (t !== 'GROUP_AT_MESSAGE_CREATE' && t !== 'GROUP_MESSAGE_CREATE') return false;
    if (ev.author?.bot === true) return false;
    const gid = gqTx.s(ev?.group_openid);
    const uid = gqTx.s(ev?.author?.member_openid);
    if (!gid || !uid) return false;
    // 白名单豁免：黑白名单生效时白名单成员不参与违禁检测
    if (hmdStore.effective(ctx, gid, uid) === 'white') return false;
    // 入群验证优先：待验成员的答题消息不参与检测
    if (yzStore.getSession(ctx, gid, uid)) return false;
    const cfg = gqWjgl.getCfg(ctx, gid);
    if (!cfg.on) return false;
    if (!cfg.fuzzy.length && !cfg.exact.length) return false;
    // 管理员 / 群主 / 最高管理员名单成员跳过
    if (gqPerm.canManage(ctx, ev)) return false;
    const text = gqTx.s(ev?.content).trim();
    if (!text) return false;
    const exactHit = cfg.exact.some((w) => text === w);
    const fuzzyHit = cfg.fuzzy.some((w) => text.includes(w));
    if (!exactHit && !fuzzyHit) return false;
    if (!await yzApi.isAdmin(ctx, gid)) return false;

    if (cfg.mode === '撤回' || cfg.mode === '撤回+禁言') await gqSend.recall(ctx, gid, gqTx.s(ev.id));
    if (cfg.mode === '禁言' || cfg.mode === '撤回+禁言') await yzApi.mute(ctx, gid, uid, cfg.muteSec * 1000);
    return true;
  },
};
