// hmd_menu: 黑白名单的文字出口：菜单、列表、查询、功能介绍
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { gqAva } from '../gq_fmt/gq_ava.ts';
import { hmdStore, type HmdKind, type HmdScope } from './hmd_store.ts';

const mark = (on: boolean): string => (on ? '🟢' : '🔴');
const ln = (label: string, cmd: string): string => gqTx.link(label, 'hbmd' + cmd);
const cmdLn = (label: string, cmd: string): string => gqTx.link(label, cmd);
const scopeName = (scope: HmdScope): string => (scope === 'global' ? '全局' : '本群');
const kindName = (kind: HmdKind): string => (kind === 'black' ? '黑名单' : '白名单');
const shortUid = (id: string): string => (id.length > 12 ? `${id.slice(0, 6)}…${id.slice(-6)}` : id);

export const hmdMenu = {
  // perm：当前操作人对两个开关有没有权限，菜单里用（有权）/（无权）标出来
  text(ctx: any, gid: string, perm: { global: boolean; group: boolean }): string {
    const s = hmdStore.snapshot(ctx, gid);
    const yes = (v: boolean): string => (v ? '有权' : '无权');
    const out: string[] = [];
    out.push(gqUi.h2(`黑白名单 · ${s.active ? '运行中' : '已关闭'}`), '');
    // 圆点本身就是开关入口：点红/绿球直接填入对应的开关指令
    out.push(`**全局开关** ${ln(mark(s.globalOn), s.globalOn ? '全局开关关' : '全局开关开')}（${yes(perm.global)}）`);
    out.push(`**本群开关** ${ln(mark(s.groupOn), s.groupOn ? '开关关' : '开关开')}（${yes(perm.group)}）`);
    out.push(`**退群自动拉黑** ${ln(mark(s.autoBlack), s.autoBlack ? '退群拉黑关' : '退群拉黑开')}（${yes(perm.group)}）`);
    out.push('', gqUi.hr, '');
    out.push(`**本群黑名单** ${s.group.black.length} 人 ${cmdLn('查看', '本群黑名单列表')}`);    out.push(`**全局黑名单** ${s.global.black.length} 人 ${cmdLn('查看', '全局黑名单列表')}`);
    out.push(`**本群白名单** ${s.group.white.length} 人 ${cmdLn('查看', '本群白名单列表')}`);
    out.push(`**全局白名单** ${s.global.white.length} 人 ${cmdLn('查看', '全局白名单列表')}`);
    out.push('', gqUi.hr, '');
    out.push(`**踢人** ${cmdLn('踢人', '踢人')}`);
    out.push(`**加黑** ${cmdLn('本群黑名单', '添加本群黑名单')} | ${cmdLn('全局黑名单', '添加全局黑名单')}`);
    out.push(`**加白** ${cmdLn('本群白名单', '添加本群白名单')} | ${cmdLn('全局白名单', '添加全局白名单')}`);
    out.push('', gqUi.hr, '');
    out.push(ln('功能介绍', '功能介绍'));
    if (!s.globalOn && !s.groupOn) out.push('', '! 全局开关和本群开关都没开：黑白名单不生效');
    else if (!s.globalOn) out.push('', '! 全局开关没开：全局名单不生效');
    else if (!s.groupOn) out.push('', '! 本群开关没开：本群名单不生效');
    return gqUi.join(out);
  },

  // 每页 15 个；底部有翻页操作，本群名单额外带「全部取消」（点击填入清空指令）
  list(ctx: any, gid: string, scope: HmdScope, kind: HmdKind, page = 1): string {
    const s = hmdStore.snapshot(ctx, gid);
    const data = scope === 'global' ? s.global : s.group;
    const list = kind === 'black' ? data.black : data.white;
    const total = list.length;
    const per = 15;
    const pages = Math.max(1, Math.ceil(total / per));
    const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
    const out: string[] = [gqUi.h2(`${scopeName(scope)}${kindName(kind)} · ${total} 人`), ''];
    if (!total) {
      out.push('暂无');
      return gqUi.join(out);
    }
    // 统一格式：32px 头像 + 前6后6 id + 垃圾桶蓝字（点了填入该用户的删除指令，命令里带完整 id）
    const delCmd = `删除${scopeName(scope)}${kindName(kind)} `;
    for (const uid of list.slice((p - 1) * per, p * per)) {
      const url = gqAva.url(ctx, { member_openid: uid });
      const ava = url ? `![#32px #32px](${url}) ` : '';
      out.push(`${ava}${gqUi.c(shortUid(uid))} ${gqTx.link('🗑', delCmd + uid)}`);
    }
    const base = `${scopeName(scope)}${kindName(kind)}列表`;
    const nav: string[] = [];
    if (p > 1) nav.push(gqTx.link('上一页', `${base} ${p - 1}`));
    if (pages > 1) nav.push(`第 ${p}/${pages} 页`);
    if (p < pages) nav.push(gqTx.link('下一页', `${base} ${p + 1}`));
    if (scope === 'group') nav.push(gqTx.link('全部取消', `清空${scopeName(scope)}${kindName(kind)}`));
    if (nav.length) out.push('', gqUi.hr, '', nav.join(' · '));
    return gqUi.join(out);
  },

  lookup(ctx: any, gid: string, uid: string): string {
    const r = hmdStore.lookup(ctx, gid, uid);
    const yn = (v: boolean): string => (v ? '是' : '否');
    const why = (id: boolean, reason: string): string => (id && reason ? `（理由：${gqTx.md(reason)}）` : '');
    const status = r.status === 'white' ? '白名单' : r.status === 'black' ? '黑名单' : '无';
    return gqUi.join([
      gqUi.h2('查黑白'),
      '',
      `**目标** ${gqUi.c(r.uid)}`,
      `**全局白名单** ${yn(r.globalWhite)}`,
      `**全局黑名单** ${yn(r.globalBlack)}${why(r.globalBlack, r.globalReason)}`,
      `**本群白名单** ${yn(r.groupWhite)}`,
      `**本群黑名单** ${yn(r.groupBlack)}${why(r.groupBlack, r.groupReason)}`,
      '',
      `**最终身份** ${gqUi.b(status)}`,
    ]);
  },

  manual(back = ln('返回菜单', '')): string {
    const blocks: { head: string; rows?: [string, string][]; prose?: string[] }[] = [
      {
        head: '【开关】',
        rows: [
          ['hbmd', '查看菜单'],
          ['hbmd开关开 / hbmd开关关', '本群开关（只管本群名单）'],
          ['hbmd全局开关开 / hbmd全局开关关', '全局开关（只管全局名单，仅最高管理员）'],
          ['hbmd退群拉黑开 / hbmd退群拉黑关', '本群退群自动拉黑（需本群开关开启）'],
        ],
        prose: [
          '两个开关相互独立：本群开关只让本群名单生效，全局开关只让全局名单生效',
          '退群自动拉黑开启且本群开关开启时，退群的人写入本群黑名单：主动退群记「主动退群」，被踢记「被动退群」，入群验证未通过记「未通过入群验证」',
        ],
      },
      {
        head: '【查看】',
        rows: [
          ['黑名单列表 / 本群黑名单列表', '本群黑名单'],
          ['全局黑名单列表', '全局黑名单'],
          ['白名单列表 / 本群白名单列表', '本群白名单'],
          ['全局白名单列表', '全局白名单'],
          ['查黑白 用户ID / 查黑白@成员', '查一个人在四张名单里的身份'],
        ],
      },
      {
        head: '【添加 · 删除】',
        rows: [
          ['添加本群黑名单@成员 理由:xxx', '支持多 @，理由可省'],
          ['添加全局黑名单 用户ID 理由:xxx', '仅最高管理员；不 @ 时只能填单个 ID'],
          ['删除本群黑名单@成员', '也支持直接写 用户ID'],
          ['删除全局黑名单 用户ID', '仅最高管理员'],
          ['清空黑名单 / 清空全局黑名单', '清本群 / 清全局'],
          ['添加本群白名单@成员', '支持多 @；同级白黑互斥，自动转移'],
          ['添加全局白名单 用户ID', '仅最高管理员；不 @ 时只能填单个 ID'],
          ['删除本群白名单@成员', '也支持直接写 用户ID'],
          ['删除全局白名单 用户ID', '仅最高管理员'],
          ['清空白名单 / 清空全局白名单', '清本群 / 清全局'],
        ],
      },
      {
        head: '【踢人】',
        rows: [
          ['踢人@成员 @成员', '固定「踢人」开头，不加 hbmd 前缀'],
        ],
        prose: [
          '多个 @ 自动去重，每 20 人一批分多次调用接口，都是普通踢出',
          '首次合并踢出失败会启用备用方案逐级二分重试（一分为二、二分为四…直到单人）',
          '接口频控 30 次/分钟，命中超频报错会等 60 秒后重试',
          '机器人须是管理员；管理员/群主等踢不动的目标会如实报移出失败',
          '白名单保护生效时跳过白名单成员',
        ],
      },
      {
        head: '【优先级】',
        prose: [
          '全局白名单 > 全局黑名单 > 本群白名单 > 本群黑名单',
          '同级黑白互斥：添加黑名单会移出同级白名单，反之亦然',
        ],
      },
      {
        head: '【生效范围】',
        prose: [
          '黑名单：入群审核直接拒绝；入群验证直接踢出；群内发言即踢；视频解析不处理',
          '白名单：入群审核直接通过；免入群验证；免刷屏检测；免禁发管理；踢人时保护',
        ],
      },
    ];
    const W = Math.max(...blocks.flatMap((b) => (b.rows || []).map((r) => gqUi.w(r[0]))));
    const L: string[] = ['hbmd · 黑白名单功能介绍', '==========================', ''];
    for (const b of blocks) {
      L.push(b.head);
      if (b.rows) L.push(...gqUi.cols(b.rows, 2, W));
      if (b.prose) L.push(...b.prose);
      L.push('');
    }
    while (L[L.length - 1] === '') L.pop();
    return [gqUi.h2('黑白名单 · 功能介绍'), '', '```text', L.join('\n'), '```', '', back].join('\n');
  },
};
