// gq_notify: 进退通知管理，支持自定义文案模板，和入群验证联动
// 优先级：入群验证 > 退群通知；进群通知要等验证通过才发
import path from 'node:path';
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqTz } from '../gq_util/gq_tz.ts';
import { gqJson } from '../gq_util/gq_json.ts';
import { gqPerm } from '../gq_util/gq_perm.ts';
import { gqMenuId } from '../gq_util/gq_menuid.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { gqAva } from '../gq_fmt/gq_ava.ts';
import { gqMem } from '../gq_util/gq_mem.ts';
import { gqSend } from './gq_send.ts';
import { yzStore } from '../gq_yz/yz_store.ts';
import { hmdStore } from '../gq_hbmd/hmd_store.ts';

type TzCfg = { join: boolean; leave: boolean; joinText: string; leaveText: string };
// 默认只给一句欢迎/告别 + 时间；详细变量交给「功能介绍」和菜单引用块
const AVATAR = '[目标头像, 大小:520*520, 预览:32*32]';
// 头像放最前面，和艾特同行；标题必须另起一行，QQ 才认行首的 #
const DEFAULT_JOIN = `${AVATAR} [艾特:目标]\n[标题, 一号:欢迎来到[群名]] · [现在时间]`;
// 退群的人已经不在群里，艾特不到，默认直接用 [用户ID] 而不是艾特；也演示一个嵌套
const DEFAULT_LEAVE = `${AVATAR} [文字, 删除线:[用户ID]已离开本群] · [现在时间]`;
const DEF: TzCfg = { join: false, leave: false, joinText: DEFAULT_JOIN, leaveText: DEFAULT_LEAVE };
const VERIFY_KICK_TTL = 60_000;
// 机器人主动踢人标记：reason='verify' 表示入群验证处罚踢出，其余为空（踢人指令/黑白名单踢出）
const verifyKicks = new Map<string, { ts: number; reason: string }>();
const key = (gid: string, uid: string): string => gid + ':' + uid;
const MENU_MOD = 'notify';

const file = (ctx: any): string => {
  const root = String(ctx?.dataPath || '').trim();
  return root ? path.join(root, 'tz.json') : '';
};
const read = (ctx: any): Record<string, any> => {
  const v = gqJson.read<any>(file(ctx), () => ({}));
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};
const write = (ctx: any, data: Record<string, any>): void => {
  gqJson.write(file(ctx), data);
};
const textOf = (v: any, fallback: string): string => typeof v === 'string' ? v.replace(/\r\n/g, '\n') : fallback;
const fixCfg = (v: any): TzCfg => {
  const o = v && typeof v === 'object' ? v : {};
  return {
    join: o.join === true || o.join === '开',
    leave: o.leave === true || o.leave === '开',
    joinText: textOf(o.joinText, DEFAULT_JOIN),
    leaveText: textOf(o.leaveText, DEFAULT_LEAVE),
  };
};

const ln = (label: string, cmd: string): string => gqTx.link(label, 'group_jt' + cmd);
const mark = (on: boolean): string => (on ? '🟢' : '🔴');
const toggle = (on: boolean, name: string): string => ln(mark(on), name + (on ? '关' : '开'));
const escapeStars = (s: string): string => String(s || '').replace(/\*/g, '\\*');
const quoteBlock = (text: string): string => escapeStars(String(text || '').replace(/\r\n/g, '\n')).split('\n')
  .map((l) => l ? `> ${l}` : '>').join('\n');

// 群信息：一次通知只拉一次。进群时间直接用 GROUP_MEMBER_ADD 上报的 timestamp，
// 不再调成员详情接口（文档里 joined_at 属于内邀接口，没必要为这个变量多打一次请求）。
const apiGet = async (ctx: any, url: string): Promise<any> => {
  try {
    const res = await ctx?.actions?.call?.(url, { __method: 'GET' });
    return res?.data ?? res ?? {};
  } catch { return {}; }
};
const fetchGroupInfo = async (ctx: any, gid: string): Promise<any> => apiGet(ctx, `/v2/groups/${gid}/info`);
// 时间一律按北京时间（Asia/Shanghai）输出，不跟宿主进程时区走
const fmtTime = (v: unknown): string => {
  const d = gqTz.date(v);
  return d ? gqTz.stamp(d) : '';
};
const image = (url: string, w: string, h: string, alt: string): string => url
  ? `![${alt}#${w}px #${h}px](${url})`
  : '';

// 只认约定好的变量；[] 里写错的不报错，原样当普通文案输出。
// 头像 / 图片的大小、预览参数缺失时也算无效变量，原样保留。
// 标题 / 文字函数的内容可以再嵌变量（艾特类除外），按括号配对递归解析。
// 普通文本和无效变量里的 * 一律转义，否则 QQ markdown 会把它当算式/强调。
const render = (tpl: string, ctx: any, gid: string, ev: any, group: any): string => {
  const uid = gqTx.s(ev?.member_openid);
  const owner = gqTx.s(group?.owner_openid);
  // GROUP_MEMBER_ADD 的 timestamp 就是入群上报时间（Unix 秒）
  const joinAt = fmtTime(ev?.timestamp ? Number(ev.timestamp) * 1000 : '') || fmtTime(Date.now());
  const groupName = gqTx.s(group?.group_name);
  const count = group?.group_member_num;
  const targetAva = gqAva.url(ctx, { member_openid: uid });
  const ownerAva = owner ? gqAva.url(ctx, { member_openid: owner }) : '';
  const isLeave = String(ev?.t || '') === 'GROUP_MEMBER_REMOVE';
  const MAX_NEST = 4;

  const closeAt = (s: string, start: number): number => {
    let level = 1;
    for (let j = start + 1; j < s.length; j++) {
      if (s[j] === '[') level += 1;
      else if (s[j] === ']') {
        level -= 1;
        if (level === 0) return j;
      }
    }
    return -1;
  };

  const resolveOne = (inner: string, depth: number): string => {
    const v = String(inner).trim();
    const literal = escapeStars('[' + inner + ']');
    if (depth >= MAX_NEST) return literal;
    let m: RegExpMatchArray | null;
    // 艾特唯一支持的嵌套：把群主 ID 取出来艾特
    if (/^艾特\s*:\s*\[群主ID\]$/.test(v)) {
      if (depth > 0) return literal;
      return owner && !(isLeave && owner === uid) ? gqUi.at(owner) : owner;
    }
    // 艾特是函数，不能嵌在别的函数里；嵌套时当无效变量原样显示
    if ((m = v.match(/^艾特\s*:\s*([^\]\s]+)$/)) || v === '艾特目标') {
      if (depth > 0) return literal;
      const at = v === '艾特目标' ? uid : String(m![1]).trim();
      const who = at === '目标' ? uid : at;
      // 退群时目标已离群，艾特不到；这时按纯文本显示 ID。艾特别人则照常。
      return isLeave && who === uid ? uid : gqUi.at(who);
    }
    if (v === '用户ID') return uid;
    if ((m = v.match(/^标题\s*,\s*(一号|二号)\s*:\s*(.+)$/))) {
      return (m[1] === '一号' ? '# ' : '## ') + resolve(String(m[2]).trim(), depth + 1);
    }
    if ((m = v.match(/^文字\s*,\s*(加粗|斜体|加粗斜体|星号斜体|删除线|下划线加粗)\s*:\s*(.+)$/))) {
      const c = resolve(String(m[2]).trim(), depth + 1);
      const styled: Record<string, string> = {
        加粗: `**${c}**`,
        斜体: `_${c}_`,
        加粗斜体: `***${c}***`,
        星号斜体: `*${c}*`,
        删除线: `~~${c}~~`,
        下划线加粗: `__${c}__`,
      };
      return styled[m[1]!] ?? literal;
    }
    if (v === '现群人数') return count == null ? '' : String(count);
    if (v === '群名') return groupName;
    if (v === '群ID') return gid;
    if (v === '群主ID') return owner;
    if (v === '现在时间') return fmtTime(Date.now());
    if (v === '进群时间') return joinAt;
    if ((m = v.match(/^目标头像\s*,\s*大小\s*:\s*\d+\s*\*\s*\d+\s*,\s*预览\s*:\s*(\d+)\s*\*\s*(\d+)$/))) {
      return image(targetAva, m[1]!, m[2]!, '目标头像');
    }
    if ((m = v.match(/^群主头像\s*,\s*大小\s*:\s*\d+\s*\*\s*\d+\s*,\s*预览\s*:\s*(\d+)\s*\*\s*(\d+)$/))) {
      return image(ownerAva, m[1]!, m[2]!, '群主头像');
    }
    if ((m = v.match(/^指定图片\s*:\s*([^,\]]+)\s*,\s*预览\s*:\s*(\d+)\s*\*\s*(\d+)$/))) {
      return image(String(m[1]).trim(), m[2]!, m[3]!, '图');
    }
    return literal;
  };

  const resolve = (s: string, depth: number): string => {
    const out: string[] = [];
    let plain = '';
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== '[') { plain += s[i]; continue; }
      const end = closeAt(s, i);
      if (end < 0) { plain += s[i]; continue; }
      out.push(escapeStars(plain));
      plain = '';
      out.push(resolveOne(s.slice(i + 1, end), depth));
      i = end;
    }
    out.push(escapeStars(plain));
    return out.join('');
  };
  return resolve(String(tpl || ''), 0);
};

// 踢人者字段各版本叫法不一，全部兜一遍；等于被踢人自己就当主动退群
const operatorOf = (ev: any): string => {
  const candidates = [
    ev?.operator_openid, ev?.operator?.member_openid, ev?.operator?.openid,
    ev?.op_member_openid, ev?.op_openid, ev?.operator_id, ev?.kicker_openid, ev?.kicker?.member_openid,
    ev?.from_openid, ev?.operator?.id,
  ];
  for (const v of candidates) {
    const id = gqTx.s(v);
    if (id) return id;
  }
  return '';
};

const sendJoin = async (ctx: any, gid: string, ev: any, tpl: string): Promise<void> => {
  const group = await fetchGroupInfo(ctx, gid);
  const body = render(tpl, ctx, gid, ev, group);
  // 不拼 gqUi.join：用户模板里换了几次行就保留几次，不能压缩；顶部也不再加标题
  await gqSend.md(ctx, gid, body, {}, false);
};
const sendLeave = async (ctx: any, gid: string, ev: any, tpl: string, note = ''): Promise<void> => {
  const uid = gqTx.s(ev?.member_openid);
  const group = await fetchGroupInfo(ctx, gid);
  let body = render(tpl, ctx, gid, ev, group);
  // 踢人者不是模板变量，但之前约好的「注明谁踢的」仍要保留
  const op = operatorOf(ev);
  if (op && op !== uid) {
    const ava = gqAva.url(ctx, { member_openid: op });
    const who = `${ava ? `![操作者头像#32px #32px](${ava}) ` : ''}${gqUi.c(op)}`;
    body += '\n\n' + who + ' 移出本群';
  }
  // 退群自动拉黑的结果声明（未开启自动拉黑时为空）
  if (note) body += '\n\n' + note;
  await gqSend.md(ctx, gid, body, {}, false);
};

// 功能介绍：用等宽代码块列全指令和变量，完整指令只出现一次
const manualText = (): string => {
  const cmds: [string, string][] = [
    ['group_jt', '查看菜单'],
    ['group_jt进群开 / group_jt进群关', '开关进群通知'],
    ['group_jt退群开 / group_jt退群关', '开关退群通知'],
    ['group_jt设置进群通知文案 文案', '设置进群文案'],
    ['group_jt设置退群通知文案 文案', '设置退群文案'],
    ['group_jt功能介绍', '本页'],
  ];
  // 变量：取值；函数：对内容做处理。两者分开列，函数内容可再嵌变量（艾特除外）
  const vars: [string, string, string][] = [
    ['[用户ID]', '当前进群/退群用户的个人 ID', '目标ID'],
    ['[现群人数]', '群当前成员数', '42'],
    ['[群名]', '群名称', '测试群'],
    ['[群ID]', '群 OpenID', 'G1'],
    ['[群主ID]', '群主 OpenID', 'OWNER001'],
    ['[现在时间]', '发送通知时的北京时间', '2026-12-16 22:07:00'],
    ['[进群时间]', '成员入群事件的上报时间', '2026-07-17 16:25:57'],
    ['[目标头像, 大小:520*520, 预览:32*32]', '目标头像；大小、预览必填', '![目标头像#32px #32px](头像直链)'],
    ['[群主头像, 大小:520*520, 预览:32*32]', '群主头像；大小、预览必填', '![群主头像#32px #32px](头像直链)'],
    ['[指定图片:url直链, 预览:32*32]', '自定义图片直链；预览必填', '![图#32px #32px](url直链)'],
  ];
  const funcs: [string, string, string][] = [
    ['[艾特:目标]', '@ 目标成员；退群时按文本显示 ID', '<qqbot-at-user id="目标ID" />'],
    ['[艾特:指定用户id]', '@ 指定成员；填目标本人时退群按文本显示', '<qqbot-at-user id="指定ID" />'],
    ['[艾特:[群主ID]]', '@ 群主；艾特唯一支持的嵌套', '<qqbot-at-user id="OWNER001" />'],
    ['[标题, 一号:内容内容]', '一级标题', '# 内容内容'],
    ['[标题, 二号:内容内容]', '二级标题', '## 内容内容'],
    ['[文字, 加粗:内容内容]', '加粗', '**内容内容**'],
    ['[文字, 斜体:内容内容]', '斜体（下划线）', '_内容内容_'],
    ['[文字, 加粗斜体:内容内容]', '加粗斜体', '***内容内容***'],
    ['[文字, 星号斜体:内容内容]', '斜体（星号）', '*内容内容*'],
    ['[文字, 删除线:内容内容]', '删除线', '~~内容内容~~'],
    ['[文字, 下划线加粗:内容内容]', '下划线加粗', '__内容内容__'],
    ['[文字, 删除线:内容内容[用户ID]内容内容]', '函数里可嵌变量；艾特仅支持嵌群主ID', '~~内容内容目标ID内容内容~~'],
  ];
  const rows = (list: [string, string, string][]): [string, string][] => list.map(([v, d, e]) => [v, `${d} → ${e}`]);
  const body = [
    '【指令】',
    ...gqUi.cols(cmds, 2),
    '',
    '【变量 · 取值】',
    ...gqUi.cols(rows(vars), 2),
    '',
    '【函数 · 处理内容】',
    ...gqUi.cols(rows(funcs), 2),
    '',
    '文案换几行就显示几行；同一行的头像/图片仍在同一行。',
    '标题必须写在行首才生效，放在句子中间会显示成普通 # 字符。无效的 [] 原样当文字，不报错。',
  ];
  return [gqUi.h2('进退通知 · 功能介绍'), '', '```text', body.join('\n'), '```'].join('\n');
};

export const gqNotify = {
  getCfg(ctx: any, gid: string): TzCfg {
    return fixCfg(read(ctx)[String(gid || '__default__')]);
  },

  editCfg(ctx: any, gid: string, fn: (c: TzCfg) => void): TzCfg {
    const data = read(ctx);
    const k = String(gid || '__default__');
    const c = fixCfg(data[k]);
    fn(c);
    data[k] = c;
    write(ctx, data);
    return c;
  },

  menu(ctx: any, gid: string): string {
    const c = gqNotify.getCfg(ctx, gid);
    return gqUi.join([
      gqUi.h2('进退通知'),
      '',
      '> 点击圆点开关，点文案链接后把新文案接在指令后面',
      '', gqUi.hr, '',
      `**进群通知** ${toggle(c.join, '进群')}`,
      `${ln('设置进群通知文案', '设置进群通知文案')} ${ln('🗑', '重置进群文案')}`,
      quoteBlock(c.joinText),
      '',
      `**退群通知** ${toggle(c.leave, '退群')}`,
      `${ln('设置退群通知文案', '设置退群通知文案')} ${ln('🗑', '重置退群文案')}`,
      quoteBlock(c.leaveText),
      '', gqUi.hr, '',
      ln('功能介绍', '功能介绍'),
    ]);
  },

  async showMenu(ctx: any, gid: string): Promise<void> {
    const old = gqMenuId.get(ctx, MENU_MOD, gid);
    const res = await gqSend.md(ctx, gid, gqNotify.menu(ctx, gid));
    const id = gqSend.id(res);
    if (!id) return;
    gqMenuId.set(ctx, MENU_MOD, gid, id);
    // 新菜单发出去再撤旧的：发失败时旧菜单还在，重启后也能把上一次的撤掉
    if (old && old !== id) await gqSend.recall(ctx, gid, old);
  },

  async refreshMenu(ctx: any, gid: string): Promise<void> {
    await gqNotify.showMenu(ctx, gid);
  },

  async handle(ctx: any, ev: any): Promise<boolean> {
    if (!ev) return false;
    const t = String(ev.t ?? '');
    if (t !== 'GROUP_AT_MESSAGE_CREATE' && t !== 'GROUP_MESSAGE_CREATE') return false;
    const gid = gqTx.s(ev?.group_openid);
    if (!gid) return false;
    gqMem.put(gid, gqTx.s(ev.id));
    // 只去掉 @ / 前导斜杠 / 行首空格，绝不 trim 换行：文案里的换行必须原样保留
    const cleaned = String(ev?.content ?? '')
      .replace(/<@[^>]*>/g, '')
      .replace(/<qqbot-at-user[^>]*>/gi, '')
      .replace(/^(?:@\S+[\t ]*)+/, '')
      .replace(/^\//, '')
      .replace(/^[\t ]+/, '');
    if (!/^group_jt/i.test(cleaned)) return false;
    const body = cleaned.slice('group_jt'.length).replace(/^[\t :：]*/, '');
    const compact = body.replace(/\s+/g, '');
    const reply = (s: string): Promise<void> => gqSend.md(ctx, gid, s);
    const canRead = gqPerm.canRead(ctx, ev);
    const canManage = gqPerm.canManage(ctx, ev);
    if (!compact || /^菜单$/i.test(compact)) { if (!canRead) return true; await gqNotify.showMenu(ctx, gid); return true; }
    if (compact === '功能介绍') {
      if (!canRead) return true;
      await gqSend.md(ctx, gid, manualText());
      return true;
    }
    // 以下全是改配置的写指令：普通成员可看菜单/功能介绍，不能改
    if (!canManage) return true;
    if (/^进群(开|关)$/.test(compact)) {
      gqNotify.editCfg(ctx, gid, (c) => { c.join = compact.endsWith('开'); });
      await gqNotify.refreshMenu(ctx, gid);
      return true;
    }
    if (/^退群(开|关)$/.test(compact)) {
      gqNotify.editCfg(ctx, gid, (c) => { c.leave = compact.endsWith('开'); });
      await gqNotify.refreshMenu(ctx, gid);
      return true;
    }
    if (compact === '重置进群文案' || compact === '重置进群通知文案') {
      gqNotify.editCfg(ctx, gid, (c) => { c.joinText = DEFAULT_JOIN; });
      await gqNotify.refreshMenu(ctx, gid);
      return true;
    }
    if (compact === '重置退群文案' || compact === '重置退群通知文案') {
      gqNotify.editCfg(ctx, gid, (c) => { c.leaveText = DEFAULT_LEAVE; });
      await gqNotify.refreshMenu(ctx, gid);
      return true;
    }
    if (/^设置进群通知文案/i.test(body)) {
      const tpl = body.slice('设置进群通知文案'.length).replace(/^[\t :：]*/, '');
      gqNotify.editCfg(ctx, gid, (c) => { c.joinText = tpl; });
      await gqNotify.refreshMenu(ctx, gid);
      return true;
    }
    if (/^设置退群通知文案/i.test(body)) {
      const tpl = body.slice('设置退群通知文案'.length).replace(/^[\t :：]*/, '');
      gqNotify.editCfg(ctx, gid, (c) => { c.leaveText = tpl; });
      await gqNotify.refreshMenu(ctx, gid);
      return true;
    }
    await reply('✕ 没有这个指令 · 发 group_jt 看菜单');
    return true;
  },

  async one(ctx: any, ev: any): Promise<void> {
    if (!ev) return;
    const gid = gqTx.s(ev.group_openid);
    const uid = gqTx.s(ev.member_openid);
    if (!gid || !uid) return;
    const cfg = gqNotify.getCfg(ctx, gid);
    if (ev.t === 'GROUP_MEMBER_ADD') {
      if (!cfg.join) return;
      const st = hmdStore.effective(ctx, gid, uid);
      if (st === 'black') return; // 黑名单成员不报喜
      // 开了入群验证就先别报喜：等人真的通过了再发进群通知；白名单免验证，照常发
      if (yzStore.getCfg(ctx, gid).on && st !== 'white') return;
      await sendJoin(ctx, gid, ev, cfg.joinText);
      return;
    }
    if (ev.t !== 'GROUP_MEMBER_REMOVE') return;
    // 机器人主动踢出（验证处罚 / 踢人指令 / 黑白名单）：退群通知一律压制，避免批量踢人刷屏
    const k = key(gid, uid);
    const hit = verifyKicks.get(k);
    const fresh = !!hit && Date.now() - hit.ts < VERIFY_KICK_TTL;
    if (fresh) verifyKicks.delete(k);
    if (fresh && hit!.reason === 'verify') {
      // 入群验证处罚踢出：yzSession.punish 已同步拉黑并在验证通报里带了状态，这里不重复处理
      return;
    }
    if (fresh) {
      // 踢人指令 / 黑白名单等机器人踢出：仍按被动退群写入本群黑名单，但不发退群通知
      hmdStore.autoBlackAdd(ctx, gid, uid, '被动退群');
      return;
    }
    // 普通退群：有操作者且不是本人 = 被踢（被动退群），否则主动退群；开启退群拉黑则写入本群黑名单
    const op = operatorOf(ev);
    const passive = !!op && op !== uid;
    const reason = passive ? '被动退群' : '主动退群';
    const st = hmdStore.autoBlackAdd(ctx, gid, uid, reason);
    if (!cfg.leave) return;
    await sendLeave(ctx, gid, ev, cfg.leaveText, gqNotify.autoBlackNote(st, reason));
  },

  // 退群自动拉黑结果的人话声明；未开启自动拉黑（off）返回空串
  autoBlackNote(status: string, reason: string): string {
    if (status === 'added') return `已加入本群黑名单（理由：${reason}）`;
    if (status === 'exists') return '已在本群黑名单';
    if (status === 'white') return '未加入本群黑名单（白名单保护）';
    return '';
  },

  // 机器人主动踢人（验证处罚 / 黑白名单 / 踢人指令）真的踢成功了才记，退群事件据此不再发退群通知；
  // 踢失败不会来 remove 事件，主动退群/被管理员踢的正常通知
  // reason='verify' 用于区分入群验证处罚踢出
  markVerifyKick(ctx: any, gid: string, uid: string, reason = ''): void {
    if (!gid || !uid) return;
    verifyKicks.set(key(gid, uid), { ts: Date.now(), reason });
  },

  // 验证通过时调用：返回 true 表示通知已代发，调用方别再发「验证通过」
  async onVerifyPass(ctx: any, gid: string, uid: string, name: string, joinAt = 0): Promise<boolean> {
    const cfg = gqNotify.getCfg(ctx, gid);
    if (!cfg.join) return false;
    // 入群事件的时间戳存在会话里，验证通过时还回去，[进群时间] 才不会变成「通过时间」
    await sendJoin(ctx, gid, { group_openid: gid, member_openid: uid, username: name, timestamp: joinAt }, cfg.joinText);
    return true;
  },
};
