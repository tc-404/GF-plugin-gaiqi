// gq_info: 「获取我的信息」直令。输出发送者自己的 id、群内名字、原名字、头像；群聊再附带本群信息，私聊不带群节点。
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { gqAva } from '../gq_fmt/gq_ava.ts';
import { gqSend } from './gq_send.ts';

const NAME = '获取我的信息';
const ROLE_NAME: Record<string, string> = {
  owner: '群主',
  admin: '管理员',
  member: '普通成员',
  bot: '机器人',
};

const textOf = (v: unknown): string => String(v == null ? '' : v)
  .replace(/^(?:<@!?[^>]*>\s*)+/, '')
  .replace(/^\//, '')
  .replace(/^[\t ]+/, '')
  .trim();

export const gqInfo = {
  async handle(ctx: any, ev: any): Promise<boolean> {
    if (!ev) return false;
    const t = String(ev?.t ?? '');
    const isGroup = t === 'GROUP_AT_MESSAGE_CREATE' || t === 'GROUP_MESSAGE_CREATE';
    const isPrivate = t === 'C2C_MESSAGE_CREATE';
    if (!isGroup && !isPrivate) return false;
    if (textOf(ev?.content) !== NAME) return false;

    const a = ev?.author ?? {};
    const gid = isGroup ? gqTx.s(ev?.group_openid) : '';
    const uid = gqTx.s(isGroup
      ? (a.member_openid || a.id || a.union_openid)
      : (a.user_openid || a.id || a.union_openid));
    if (!uid) return true;

    const card = gqTx.s(a.member_nickname || a.nickname);
    const orig = gqTx.s(a.username || a.nickname);
    const role = ROLE_NAME[gqTx.s(a.member_role).toLowerCase()] || '';
    const ava = gqTx.url(a.avatar) || gqAva.url(ctx, { member_openid: uid });

    let groupName = '';
    let groupNum = '';
    if (isGroup && gid) {
      try {
        const res: any = await ctx.actions.call(`/v2/groups/${gid}/info`, { __method: 'GET' });
        const d = res?.data ?? res ?? {};
        groupName = gqTx.s(d.group_name);
        groupNum = d.group_member_num == null ? '' : String(d.group_member_num);
      } catch { /* 拉不到群信息就显示未知，不影响用户信息 */ }
    }

    const out: string[] = [gqUi.h2('获取我的信息'), ''];
    if (ava) out.push(`![#120px #120px](${ava})`, '');
    out.push(gqUi.b('用户信息'));
    out.push(`- **用户ID**：${gqUi.c(uid)}`);
    if (isGroup) {
      out.push(`- **群内身份**：${role || '未知'}`);
      out.push(`- **群内名字**：${gqTx.name(card) || '未知'}`);
    }
    out.push(`- **原名字**：${gqTx.name(orig) || '未知'}`);
    if (isGroup) {
      out.push('', gqUi.hr, '', gqUi.b('本群信息'));
      out.push(`- **本群名字**：${gqTx.name(groupName) || '未知'}`);
      out.push(`- **本群ID**：${gqUi.c(gid)}`);
      out.push(`- **本群人数**：${groupNum || '未知'}`);
    }
    const md = gqUi.join(out);

    if (isGroup) {
      await gqSend.md(ctx, gid, md);
    } else {
      await gqSend.mdUser(ctx, uid, md, gqTx.s(ev?.id));
    }
    return true;
  },
};
