// yz_api: 入群验证需要的官方接口封装
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqTz } from '../gq_util/gq_tz.ts';
import { gqSend } from '../gq_core/gq_send.ts';
import { gqNotify } from '../gq_core/gq_notify.ts';

const adminCache = new Map<string, { ok: boolean; ts: number }>();
const msgId = (res: any): string => String(res?.id || res?.message_id || res?.data?.id || res?.data?.message_id || '');

// 北京时间周几（1=周一…7=周日）+ 当天分钟数，统一走 gqTz（Asia/Shanghai），不跟宿主时区走
const bjNow = (): { day: number; time: number } => gqTz.weekMinute();

const mins = (s: unknown): number => {
  const v = String(s || '').match(/^(\d{1,2}):(\d{2})$/);
  return v ? Number(v[1]) * 60 + Number(v[2]) : -1;
};

const inRange = (now: number, from: number, to: number): boolean => {
  if (from < 0 || to < 0) return false;
  return from <= to ? now >= from && now <= to : now >= from || now <= to;
};

export const yzApi = {
  msgId,

  async get(ctx: any, url: string): Promise<any> {
    return await ctx.actions.call(url, { __method: 'GET' });
  },

  // 优先用官方「获取机器人群内状态」直接读 member_role；拿不到再退回权限试探
  async isAdmin(ctx: any, gid: string): Promise<boolean> {
    const hit = adminCache.get(gid);
    const ttl = hit?.ok ? 3e5 : 6e4;
    if (hit && Date.now() - hit.ts < ttl) return hit.ok;
    let ok = false;
    try {
      const res: any = await yzApi.get(ctx, `/v2/groups/${gid}/bot_state`);
      const data = res?.data ?? res;
      const role = gqTx.s(data?.member_role);
      // 接口通了就是权威结果：member 直接判否，不让试探接口翻案
      if (!role) throw new Error('bot_state 没返回 member_role');
      ok = role === 'admin' || role === 'owner';
    } catch {
      const probes = [
        `/v2/groups/${gid}/join_request_list?limit=1&cursor=`,
        `/v2/groups/${gid}/restrict_chat_setting`,
      ];
      for (const url of probes) {
        try { await yzApi.get(ctx, url); ok = true; break; } catch { /* 换下一个探测接口 */ }
      }
    }
    adminCache.set(gid, { ok, ts: Date.now() });
    return ok;
  },

  async userRole(ctx: any, gid: string, uid: string): Promise<string | null> {
    try {
      const res: any = await yzApi.get(ctx, `/v2/groups/${gid}/members/${uid}`);
      const data = res?.data ?? res;
      if (data?.bot === true) return 'bot';
      return String(data?.member_role || 'member');
    } catch { return null; }
  },

  async allShut(ctx: any, gid: string): Promise<boolean> {
    try {
      const res: any = await yzApi.get(ctx, `/v2/groups/${gid}/restrict_chat_setting`);
      const data = res?.data ?? res;
      const rule = data?.global_rule || {};
      const mode = String(rule.mode || 'none');
      if (mode === 'always') return true;
      if (mode !== 'schedule') return false;
      const now = Date.now();
      const today = bjNow();
      const timed = Array.isArray(rule.schedule_rules) && rule.schedule_rules.some((r: any) =>
        r?.enabled === true && Date.parse(r.start_at) <= now && now <= Date.parse(r.end_at));
      if (timed) return true;
      return Array.isArray(rule.recurring_rules) && rule.recurring_rules.some((r: any) =>
        r?.enabled === true && Array.isArray(r.weekdays) && r.weekdays.includes(today.day)
        && inRange(today.time, mins(r.start_time), mins(r.end_time)));
    } catch { return false; }
  },

  async send(ctx: any, gid: string, content: string, keyboard?: any, passive = false): Promise<string> {
    const extra: any = {};
    if (keyboard) extra.keyboard = keyboard;
    const res = await gqSend.md(ctx, gid, content, extra, passive);
    return msgId(res);
  },

  async recall(ctx: any, gid: string, id: string): Promise<void> {
    if (!id) return;
    try { await ctx.actions.call(`/v2/groups/${gid}/messages/${id}`, { __method: 'DELETE' }); } catch { /* 超时或权限不足就跳过 */ }
  },

  async mute(ctx: any, gid: string, uid: string, ms: number): Promise<boolean> {
    try {
      await ctx.actions.call(`/v2/groups/${gid}/restrict_chat_setting`, {
        members: [{ op: 'add', member_openid: uid, mute_expire_at: new Date(Date.now() + ms).toISOString() }],
      });
      return true;
    } catch { return false; }
  },

  async unmute(ctx: any, gid: string, uid: string): Promise<void> {
    try {
      await ctx.actions.call(`/v2/groups/${gid}/restrict_chat_setting`, {
        members: [{ op: 'del', member_openid: uid, mute_expire_at: '' }],
      });
    } catch { /* 忽略 */ }
  },

  // 踢人结果必须回传：40103011 / 40103012 是「机器人或群主没开移除群成员」，日常会撞上
  async kick(ctx: any, gid: string, uid: string): Promise<boolean> {
    const r = await yzApi.kickMany(ctx, gid, [uid]);
    return r.ok;
  },

  // 批量移除成员：官方接口一次最多 20 个，调用方负责分片
  async kickMany(ctx: any, gid: string, uids: string[]): Promise<{ ok: boolean; err: string }> {
    if (!uids?.length) return { ok: true, err: '' };
    try {
      await ctx.actions.call(`/v2/groups/${gid}/batch_remove_members`, { member_openids: uids });
      // 机器人主动踢出成功：标记一下，随后的退群事件不再发退群通知（避免批量踢人时刷屏）
      for (const uid of uids) gqNotify.markVerifyKick(ctx, gid, gqTx.s(uid));
      return { ok: true, err: '' };
    } catch (e: any) {
      return { ok: false, err: String(e?.message || e || '') };
    }
  },

  async ack(ctx: any, id: string): Promise<void> {
    if (!id) return;
    try { await ctx.actions.call(`/interactions/${id}`, { __method: 'PUT', code: 0 }); } catch { /* 忽略 */ }
  },
};
