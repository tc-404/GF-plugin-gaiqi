// gq_evt: 申请事件按三档处理，仅人工档输出卡片，消息事件转指令
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqMem } from '../gq_util/gq_mem.ts';
import { gqAva } from '../gq_fmt/gq_ava.ts';
import { gqSend } from './gq_send.ts';
import { gqCmd } from './gq_cmd.ts';
import { gqAudit } from './gq_audit.ts';
import { gqManual } from './gq_manual.ts';
import { gqWait } from './gq_wait.ts';

export const gqEvt = {
  async one(ctx: any, ev: any): Promise<void> {
    if (!ev || ev.t !== 'GROUP_JOIN_REQUEST') return;
    const gid = gqTx.s(ev.group_openid);
    const key = gqTx.s(ev.join_request_id) || gid + gqTx.s(ev.member_openid);
    if (!gid || !gqMem.take(key)) return;
    let verdict = '';
    try {
      verdict = await gqAudit.check(ctx, ev);
      if (verdict === '人工') {
        const name = await gqWait.name(ctx, gid, ev);
        await gqSend.md(ctx, gid, gqManual.card(ev, gqAva.url(ctx, ev), name));
        return;
      }
      await gqAudit.apply(ctx, ev, verdict);
    } catch (err: any) {
      ctx?.logger?.error?.('[钙妻] 审核失败：' + (err?.message || String(err)));
    }
  },

  async msg(ctx: any, ev: any): Promise<void> {
    if (!ev) return;
    if (ev.t !== 'GROUP_AT_MESSAGE_CREATE' && ev.t !== 'GROUP_MESSAGE_CREATE') return;
    gqMem.put(gqTx.s(ev.group_openid), gqTx.s(ev.id));
    await gqCmd.handle(ctx, ev);
  },
};
