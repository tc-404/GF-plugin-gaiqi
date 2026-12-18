// gq_send: Markdown 通报，先借最近 msg_id 走被动；撞去重换 seq 重试，被动走不通才用主动
import { gqMem } from '../gq_util/gq_mem.ts';

// 同一条用户消息最多回 50 次，序号必须递增，否则平台判重复
const gqSeq = new Map<string, number>();

const nextSeq = (mid: string): number => {
  const n = (gqSeq.get(mid) || 0) + 1;
  gqSeq.set(mid, n);
  if (gqSeq.size > 200) gqSeq.clear();
  return n;
};

export const gqSend = {
  // 发送响应里的消息 id，撤回时要用
  id(res: any): string {
    return String(res?.id || res?.message_id || res?.data?.id || res?.data?.message_id || '');
  },

  async recall(ctx: any, gid: string, mid: string): Promise<void> {
    if (!gid || !mid) return;
    try { await ctx.actions.call(`/v2/groups/${gid}/messages/${mid}`, { __method: 'DELETE' }); } catch { /* 超窗口或没权限就留着 */ }
  },

  // 被动优先：撞去重换 seq 重试；被动实在走不通，最后才降级主动
  async post(ctx: any, gid: string, fields: any, passive = true): Promise<any> {
    if (!gid || !fields) return null;
    const path = `/v2/groups/${gid}/messages`;
    const mid = passive ? gqMem.get(gid) : '';
    if (!mid) return await ctx.actions.call(path, { ...fields });
    for (let attempt = 0; attempt < 4; attempt++) {
      const body: any = { ...fields };
      const seq = nextSeq(mid);
      if (seq <= 50) Object.assign(body, { msg_id: mid, msg_seq: seq });
      try {
        return await ctx.actions.call(path, body);
      } catch (e: any) {
        const msg = String(e?.message || e || '');
        const passiveTrouble = /去重|msgseq|msg_id|msgid|越权|过期/i.test(msg);
        if (!body.msg_id || !passiveTrouble || attempt === 3) {
          return await ctx.actions.call(path, { ...fields });
        }
      }
    }
    throw new Error('unreachable');
  },

  async md(ctx: any, gid: string, content: string, extra: any = {}, passive = true): Promise<any> {
    if (!content) return null;
    return gqSend.post(ctx, gid, { msg_type: 2, markdown: { content }, ...extra }, passive);
  },

  // 单聊 Markdown：被动回复用触发消息的 id；撞去重再退化主动
  async mdUser(ctx: any, openid: string, content: string, msgId = ''): Promise<any> {
    if (!openid || !content) return null;
    const path = `/v2/users/${openid}/messages`;
    const base = { msg_type: 2, markdown: { content } };
    try {
      return await ctx.actions.call(path, msgId ? { ...base, msg_id: msgId, msg_seq: 1 } : base);
    } catch (e: any) {
      if (!msgId) throw e;
      const msg = String(e?.message || e || '');
      if (!/去重|msgseq|msg_id|msgid|越权|过期/i.test(msg)) throw e;
      return await ctx.actions.call(path, base);
    }
  },
};
