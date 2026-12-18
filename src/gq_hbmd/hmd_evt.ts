// hmd_evt: 黑白名单指令与群消息拦截。
// 带 hbmd 前缀：菜单 / 开关 / 功能介绍；不带前缀：踢人、黑/白名单增删清空列表、查黑白（对齐 MKbot 写法）。
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqPerm } from '../gq_util/gq_perm.ts';
import { gqMem } from '../gq_util/gq_mem.ts';
import { gqMenuId } from '../gq_util/gq_menuid.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { gqSend } from '../gq_core/gq_send.ts';
import { gqAva } from '../gq_fmt/gq_ava.ts';
import { yzStore } from '../gq_yz/yz_store.ts';
import { yzSession } from '../gq_yz/yz_session.ts';
import { yzApi } from '../gq_yz/yz_api.ts';
import { hmdStore, type HmdKind, type HmdScope } from './hmd_store.ts';
import { hmdMenu } from './hmd_menu.ts';
import { hmdKick, hmdRole, type KickResult } from './hmd_kick.ts';

const MENU_MOD = 'hbmd';
const ID_RE = /^[0-9A-Za-z_-]{1,128}$/;
const MENTION_TAG = /<@!?[^>]*>|<qqbot-at-user\s+id="[^"]+"\s*\/?>/gi;

const scopeName = (scope: HmdScope): string => (scope === 'global' ? '全局' : '本群');
const kindName = (kind: HmdKind): string => (kind === 'black' ? '黑名单' : '白名单');

// 群消息 content 开头可能还挂着 @机器人 的标签，先剥掉；保留消息内部 @ 目标的标签
const cleanText = (content: unknown): string => String(content ?? '')
  .replace(/^(?:<@!?[^>]*>\s*)+/, '')
  .replace(/^\//, '')
  .replace(/^[\t ]+/, '')
  .trim();

// 目标：mentions 数组 + 正文里的 @ 标签；排除机器人自己与 @全体成员。
// 带上平台在 mentions 里给的 member_role / bot 标记：机器人账号踢不了、群主/管理员未必踢得动，
// 提前标出来避免无用接口调用（也避免整个批次被接口拒绝）。
type MentionInfo = { id: string; role: string; bot: boolean };
const mentionList = (ev: any, text: string): MentionInfo[] => {
  const map = new Map<string, MentionInfo>();
  const botIds = new Set<string>();
  // 正文最开头的 <@机器人id> 前缀算机器人自己（平台没剥干净时也不该被当成目标）
  const lead = String(ev?.content ?? '').match(/^(?:<@!?[^>]*>\s*)+/);
  if (lead) {
    for (const mm of lead[0].matchAll(/<@!?([^>]+)>/g)) {
      const id = gqTx.s(mm[1]);
      if (id) botIds.add(id);
    }
  }
  const add = (raw: unknown, role = '', bot = false): void => {
    const id = gqTx.s(raw);
    if (!id || id === 'everyone' || id === 'all' || botIds.has(id)) return;
    const prev = map.get(id);
    if (prev) {
      if (!prev.role && role) prev.role = role;
      if (bot) prev.bot = true;
      return;
    }
    map.set(id, { id, role, bot });
  };
  const list = Array.isArray(ev?.mentions) ? ev.mentions : [];
  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const id = gqTx.s(m.member_openid || m.user_openid || m.id);
    // is_you 才是机器人自己；bot:true 也可能是群里的其它机器人账号，要保留
    if (m.is_you === true || m.scope === 'all') { if (id) botIds.add(id); continue; }
    add(m.member_openid ?? m.user_openid ?? m.id, gqTx.s(m.member_role), m.bot === true);
  }
  for (const mm of text.matchAll(/<@!?([^>]+)>/g)) add(mm[1]);
  for (const mm of text.matchAll(/<qqbot-at-user\s+id="([^"]+)"\s*\/?>/gi)) add(mm[1]);
  return [...map.values()];
};
const mentionIds = (ev: any, text: string): string[] => mentionList(ev, text).map((m) => m.id);

// 剥掉正文里的 @ 标签 / @昵称 / 空白，剩下的才该是命令文本本身
const stripMentions = (s: string): string => String(s ?? '')
  .replace(MENTION_TAG, ' ')
  .replace(/@\S+/g, ' ')
  .replace(/\s+/g, '')
  .trim();

const splitReason = (s: string): { body: string; reason: string } => {
  const m = String(s ?? '').match(/^(.*?)\s*(?:理由|原因)\s*[:：]\s*([\s\S]*)$/);
  if (!m) return { body: String(s ?? '').trim(), reason: '' };
  return { body: String(m[1] ?? '').trim(), reason: String(m[2] ?? '').trim() };
};

const offText = (ctx: any, gid: string, scope?: HmdScope): string => {
  if (scope === 'global') return '✕ 全局名单未开启：全局开关没开，发 hbmd全局开关开 开启（仅最高管理员）';
  if (scope === 'group') return '✕ 本群名单未开启：本群开关没开，发 hbmd开关开 开启';
  return '✕ 黑白名单未开启：全局开关和本群开关都没开';
};

// 最终报告里的用户 id 只显示前 6 后 6，中间用省略号
const shortUid = (id: string): string => (id.length > 12 ? `${id.slice(0, 6)}…${id.slice(-6)}` : id);

// 最终报告：一行汇总 + 逐个用户（32px 头像预览 + 行内代码 id + 结果）
const kickReport = (ctx: any, r: KickResult): string[] => {
  if (r.noPerm) return ['✕ 窝没有群管权限唉～'];
  if (!r.items.length) return ['没有可移出的目标'];
  const head: string[] = [];
  if (r.ok.length) head.push(`🟢 已移出本群 ${r.ok.length} 人`);
  if (r.fail.length) head.push(`🔴 移出失败 ${r.fail.length} 人`);
  if (r.white.length) head.push(`🔵 白名单保护 ${r.white.length} 人`);
  const out: string[] = [head.join(' · '), ''];
  for (const it of r.items) {
    const url = gqAva.url(ctx, { member_openid: it.uid });
    const ava = url ? `![#32px #32px](${url}) ` : '';
    let tail = '🔴 移出失败';
    if (it.status === 'ok') tail = '🟢 已移出';
    else if (it.status === 'white') tail = '🔵 白名单保护';
    else if (it.error) tail += `（${gqTx.md(it.error)}）`;
    out.push(`${ava}${gqUi.c(shortUid(it.uid))} ${tail}`);
  }
  return out;
};

const showMenu = async (ctx: any, gid: string, ev: any): Promise<void> => {
  const old = gqMenuId.get(ctx, MENU_MOD, gid);
  const perm = { global: gqPerm.isSuperAdmin(ctx, ev), group: gqPerm.isGroupAdmin(ev) };
  const res = await gqSend.md(ctx, gid, hmdMenu.text(ctx, gid, perm));
  const id = gqSend.id(res);
  if (!id) return;
  gqMenuId.set(ctx, MENU_MOD, gid, id);
  if (old && old !== id) await gqSend.recall(ctx, gid, old);
};
const refreshMenu = async (ctx: any, gid: string, ev: any): Promise<void> => { await showMenu(ctx, gid, ev); };

export const gqHmd = {
  // 群消息拦截：黑名单成员（且黑白名单生效、机器人有权限、身份高于对方）一发言就踢并撤回
  // 返回 true 表示已踢走，后续指令/解析不再处理；踢不动则返回 false 交给正常流程（刷屏检测照常管他）
  async check(ctx: any, ev: any): Promise<boolean> {
    if (!ev) return false;
    const t = String(ev?.t ?? '');
    if (t !== 'GROUP_AT_MESSAGE_CREATE' && t !== 'GROUP_MESSAGE_CREATE') return false;
    if (ev?.author?.bot === true) return false;
    const gid = gqTx.s(ev?.group_openid);
    const uid = gqTx.s(ev?.author?.member_openid);
    if (!gid || !uid) return false;
    const role = gqTx.s(ev?.author?.member_role);
    if (role === 'bot') return false;
    if (hmdStore.effective(ctx, gid, uid) !== 'black') return false;
    const bRank = await hmdRole.botRank(ctx, gid);
    if (bRank < 2) return false;
    // 机器人身份必须严格高于目标（机器人是群主时可以踢管理员，是管理员时只踢普通成员）
    if (hmdRole.rank(role) >= bRank) return false;
    const res = await yzApi.kickMany(ctx, gid, [uid]);
    if (!res.ok) return false;
    await gqSend.recall(ctx, gid, gqTx.s(ev?.id));
    ctx?.logger?.info?.(`[hbmd] 黑名单成员发言已移出 · 群=${gqTx.short(gid)} · 用户=${gqTx.short(uid)}`);
    return true;
  },

  async handle(ctx: any, ev: any): Promise<boolean> {
    if (!ev) return false;
    const t = String(ev?.t ?? '');
    if (t !== 'GROUP_AT_MESSAGE_CREATE' && t !== 'GROUP_MESSAGE_CREATE') return false;
    const gid = gqTx.s(ev?.group_openid);
    if (!gid) return false;
    const text = cleanText(ev?.content);
    if (!text) return false;
    const reply = (s: string): Promise<void> => gqSend.md(ctx, gid, s);

    // ---- hbmd 前缀：菜单 / 开关 / 功能介绍 ----
    if (/^hbmd/i.test(text)) {
      gqMem.put(gid, gqTx.s(ev?.id));
      const body = text.slice(4).replace(/^[\s:：]*/, '').trim();
      const compact = body.replace(/\s+/g, '');
      const canRead = gqPerm.canRead(ctx, ev);
      const canManage = gqPerm.canManage(ctx, ev);
      if (!body || /^菜单$/i.test(compact)) {
        if (!canRead) return true;
        // 普通成员也能看菜单：showMenu 按开关显示（有权）/（无权），写操作照样拦
        await showMenu(ctx, gid, ev);
        return true;
      }
      if (compact === '功能介绍' || compact === '说明书') {
        if (!canRead) return true;
        await reply(hmdMenu.manual(gqTx.link('返回菜单', 'hbmd')));
        return true;
      }
      // 以下全是改配置的写指令：普通成员可看不可改，保持原机制静默忽略
      if (!canManage) return true;
      if (compact === '开关开' || compact === '开关关' || compact === '本群开关开' || compact === '本群开关关') {
        if (!gqPerm.isGroupAdmin(ev)) { await reply('✕ 本群开关仅群主/管理员可设置'); return true; }
        hmdStore.setGroupOn(ctx, gid, compact.endsWith('开'));
        await refreshMenu(ctx, gid, ev);
        return true;
      }
      if (compact === '退群拉黑开' || compact === '退群拉黑关') {
        if (!gqPerm.isGroupAdmin(ev)) { await reply('✕ 退群自动拉黑仅群主/管理员可设置'); return true; }
        hmdStore.setAutoBlack(ctx, gid, compact.endsWith('开'));
        await refreshMenu(ctx, gid, ev);
        return true;
      }
      if (compact === '全局开关开' || compact === '全局开关关') {
        if (!gqPerm.isSuperAdmin(ctx, ev)) { await reply('✕ 全局开关仅最高管理员可设置'); return true; }
        hmdStore.setGlobalOn(ctx, compact.endsWith('开'));
        await refreshMenu(ctx, gid, ev);
        return true;
      }
      await reply('✕ 没有这个指令 · 发 hbmd 看菜单');
      return true;
    }

    // ---- 踢人：固定「踢人」开头，后面只能跟 @ 目标（不带 hbmd 前缀）----
    if (text.startsWith('踢人')) {
      const rest = text.slice(2);
      if (stripMentions(rest)) return false; // 「踢人呢」之类不认
      gqMem.put(gid, gqTx.s(ev?.id));
      if (!gqPerm.canManage(ctx, ev)) return true;
      // 操作人自己不能被移出（接口会拒绝整批）：先过滤，再交给踢人封装
      const selfId = gqTx.s(ev?.author?.member_openid);
      const all = mentionList(ev, rest);
      const infos = all.filter((m) => m.id !== selfId);
      if (!infos.length) {
        await reply(all.length ? '✕ 不能移出自己' : '✕ 要 @ 要踢的人 · 例 `踢人@某人 @某人`');
        return true;
      }
      const hints: Record<string, { role?: string; bot?: boolean }> = {};
      for (const m of infos) hints[m.id] = { role: m.role, bot: m.bot };
      const r = await hmdKick.kick(ctx, gid, infos.map((m) => m.id), [selfId], hints);
      const lines = [gqUi.h2('踢人'), '', ...kickReport(ctx, r)];
      // 被 @ 的操作人自己会被过滤掉，报告里补一行说明，避免「@ 三人只显示两人」的困惑
      if (all.some((m) => m.id === selfId)) {
        const url = gqAva.url(ctx, { member_openid: selfId });
        lines.push(`${url ? `![#32px #32px](${url}) ` : ''}${gqUi.c(shortUid(selfId))} 🔵 操作人自己，已跳过`);
      }
      await reply(gqUi.join(lines));
      return true;
    }

    // ---- 列表：黑名单列表 / 本群黑名单列表 / 全局黑名单列表 / 白名单列表 …（可带页码，如「本群黑名单列表 2」）----
    const listM = text.match(/^(本群|全局)?(黑名单|白名单)列表(?:\s*(\d{1,4}))?$/);
    if (listM) {
      gqMem.put(gid, gqTx.s(ev?.id));
      if (!gqPerm.canManage(ctx, ev)) return true;
      const scope: HmdScope = listM[1] === '全局' ? 'global' : 'group';
      const kind: HmdKind = listM[2] === '黑名单' ? 'black' : 'white';
      const page = Math.max(1, Number(listM[3]) || 1);
      if (scope === 'global' ? !hmdStore.isGlobalOn(ctx) : !hmdStore.isGroupOn(ctx, gid)) {
        await reply(offText(ctx, gid, scope));
        return true;
      }
      await reply(hmdMenu.list(ctx, gid, scope, kind, page));
      return true;
    }

    // ---- 查黑白 用户ID / 查黑白@成员 ----
    if (text.startsWith('查黑白')) {
      const rest = text.slice(3);
      const ats = mentionIds(ev, rest);
      const leftover = stripMentions(rest);
      if (!ats.length && leftover && !ID_RE.test(leftover)) return false;
      gqMem.put(gid, gqTx.s(ev?.id));
      if (!gqPerm.canManage(ctx, ev)) return true;
      if (!hmdStore.active(ctx, gid)) { await reply(offText(ctx, gid)); return true; }
      const uid = ats[0] || leftover;
      if (!uid) { await reply('✕ 查黑白后面跟用户ID或 @成员，例 `查黑白 用户ID`'); return true; }
      await reply(hmdMenu.lookup(ctx, gid, uid));
      return true;
    }

    // ---- 添加 / 删除 / 清空 +（本群|全局）+（黑名单|白名单）----
    const opM = text.match(/^(添加|新增|删除|清空)(本群|全局)?(黑名单|白名单)([\s\S]*)$/);
    if (opM) {
      gqMem.put(gid, gqTx.s(ev?.id));
      const op = opM[1] === '删除' ? 'remove' : opM[1] === '清空' ? 'clear' : 'add';
      const scope: HmdScope = opM[2] === '全局' ? 'global' : 'group';
      const kind: HmdKind = opM[3] === '黑名单' ? 'black' : 'white';
      const rest = opM[4] || '';
      if (!gqPerm.canManage(ctx, ev)) return true;
      if (scope === 'global' && !gqPerm.isSuperAdmin(ctx, ev)) {
        await reply(`✕ 全局${kindName(kind)}仅最高管理员可操作`);
        return true;
      }
      if (scope === 'global' ? !hmdStore.isGlobalOn(ctx) : !hmdStore.isGroupOn(ctx, gid)) {
        await reply(offText(ctx, gid, scope));
        return true;
      }
      const sName = scopeName(scope);
      const kName = kindName(kind);

      if (op === 'clear') {
        if (rest.trim()) { await reply('✕ 清空指令后面不用跟内容'); return true; }
        const n = hmdStore.clear(ctx, scope, kind, gid);
        await reply(`✓ 已清空${sName}${kName}（原 ${n} 人）`);
        return true;
      }

      const { body, reason } = splitReason(rest);
      const atsInfo = mentionList(ev, rest);
      const ats = atsInfo.map((m) => m.id);
      let targets: string[] = ats;
      const hints: Record<string, { role?: string; bot?: boolean }> = {};
      for (const m of atsInfo) hints[m.id] = { role: m.role, bot: m.bot };
      if (!ats.length) {
        const id = stripMentions(body);
        if (!id) {
          const example = scope === 'global'
            ? `添加全局${kName} 用户ID${kind === 'black' ? ' 理由:xxx' : ''}`
            : `添加本群${kName}@成员${kind === 'black' ? ' 理由:xxx' : ''}`;
          await reply(gqUi.lines(`✕ ${op === 'add' ? '添加' : '删除'}${kName}要给目标`, `照这个写 ${gqUi.c(example)}`));
          return true;
        }
        if (!ID_RE.test(id)) {
          await reply('✕ 不 @ 时只能填单个用户ID（字母数字，不能有空格）');
          return true;
        }
        targets = [id];
      } else if (stripMentions(body)) {
        await reply('✕ 带了 @ 就不要再写用户ID');
        return true;
      }

      if (op === 'add') {
        const why = kind === 'black' ? gqTx.s(reason).slice(0, 100) : '';
        const res = hmdStore.add(ctx, scope, kind, gid, targets, why);
        const title = gqUi.h2(`添加${sName}${kName}`);
        if (kind === 'black') {
          // 重复添加的（已在名单里）不再展示新增信息；但能踢还是照常踢
          const dup = new Set(res.filter((x) => !x.added).map((x) => x.uid));
          // 正在验证中的目标先取消验证（会解禁、撤题），再尝试直接移出本群
          for (const uid of targets) {
            if (yzStore.getSession(ctx, gid, uid)) await yzSession.abort(ctx, gid, uid);
          }
          const kr = await hmdKick.kick(ctx, gid, targets, [gqTx.s(ev?.author?.member_openid)], hints);
          // 与白名单统一格式：标题 + 逐行 头像 + 前6后6 id + 颜色球
          // 🟢 已踢出 / 🔴 没踢出 / 🔵 跳过（白名单保护，或重复添加且没踢动）
          const lines: string[] = [title, ''];
          if (kr.noPerm) lines.push('🔴 窝没有群管权限唉～');
          else if (!kr.items.length) lines.push('🔵 没有可移出的目标');
          else {
            for (const it of kr.items) {
              const url = gqAva.url(ctx, { member_openid: it.uid });
              const ava = url ? `![#32px #32px](${url}) ` : '';
              let ball = '🔴';
              if (it.status === 'ok') ball = '🟢';
              else if (it.status === 'white' || dup.has(it.uid)) ball = '🔵';
              lines.push(`${ava}${gqUi.c(shortUid(it.uid))} ${ball}`);
            }
          }
          await reply(gqUi.join(lines));
          return true;
        }
        // 白名单：同标题 + 同逐行格式，🟢 已加入 / 🔵 已存在跳过
        const lines: string[] = [title, ''];
        for (const r of res) {
          const url = gqAva.url(ctx, { member_openid: r.uid });
          const ava = url ? `![#32px #32px](${url}) ` : '';
          lines.push(`${ava}${gqUi.c(shortUid(r.uid))} ${r.added ? '🟢' : '🔵'}`);
        }
        await reply(gqUi.join(lines));
        return true;
      }

      const res = hmdStore.remove(ctx, scope, kind, gid, targets);
      const gone = res.filter((x) => x.removed).length;
      const missing = res.length - gone;
      const lines: string[] = [`✓ 已移出${sName}${kName} ${gone} 人${missing ? ` · 不在名单 ${missing} 人` : ''}`];
      for (const r of res) lines.push(`- ${gqUi.c(r.uid)} ${r.removed ? '已删除' : '不在名单'}`);
      await reply(gqUi.join(lines));
      return true;
    }

    return false;
  },
};
