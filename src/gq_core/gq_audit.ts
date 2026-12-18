// gq_audit: 答案审核，字数/答案两模式、三档处理、过滤词与每日限额
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqTz } from '../gq_util/gq_tz.ts';
import { gqStore } from '../gq_util/gq_store.ts';
import { hmdStore } from '../gq_hbmd/hmd_store.ts';

export const gqAudit = {
  answer(ev: any): string {
    const vi = ev?.verify_info || {};
    const qa = Array.isArray(vi.review_qa_list) ? vi.review_qa_list[0] : null;
    return gqTx.s(qa?.answer ?? vi.verify_message);
  },

  fail(r: any): string {
    return r.fail === '人工' ? '人工' : r.fail === '拉黑' ? '拉黑' : '拒绝';
  },

  async check(ctx: any, ev: any): Promise<string> {
    const gid = gqTx.s(ev?.group_openid);
    const uid = gqTx.s(ev?.member_openid);
    const r = gqStore.get(ctx, gid);
    if (!r.on) return '未开启';
    const ans = gqAudit.answer(ev);
    // 黑白名单生效时：白名单直接通过，黑名单直接拒绝（不看规则与每日上限）
    const st = hmdStore.effective(ctx, gid, uid);
    if (st === 'white') return '通过';
    if (st === 'black') return '拒绝';

    if ((r.filters || []).some((w: string) => w && ans.includes(w))) return gqAudit.fail(r);

    let pass = false;
    if (r.mode === '答案') {
      pass = (r.ans || []).some((a: string) => a && ans === a)
        || (r.fuzzy || []).some((a: string) => a && ans.includes(a));
    } else {
      const min = Number(r.len) || 0;
      pass = min === 0 || ans.length >= min;
    }
    if (!pass) return gqAudit.fail(r);

    // 每日上限只算放行的申请：被拒的不占名额；days 只留当天，避免越存越大
    if (Number(r.daily) > 0) {
      let over = false;
      gqStore.edit(ctx, gid, (x) => {
        // 跨天一律按北京时间算，不跟宿主进程时区走
        const day = gqTz.day();
        const tab: any = { ...(((x.days || {})[day]) || {}) };
        const n = Number(tab[uid] || 0);
        if (n >= Number(r.daily)) over = true;
        else tab[uid] = n + 1;
        x.days = { [day]: tab };
        return '';
      });
      if (over) return gqAudit.fail(r);
    }
    return '通过';
  },

  async decide(ctx: any, item: any): Promise<void> {
    if (!item?.gid || !item?.uid || !item?.op) return;
    const body: any = { op: item.op };
    if (item.jid) body.join_request_id = item.jid;
    if (item.op === 'decline') {
      body.reject_reason = gqTx.s(item.reason) || '不符合本群审核规则';
      if (item.blacklist) body.add_to_member_blacklist = true;
    }
    await ctx.actions.call(`/v2/groups/${item.gid}/approval_join_request/${item.uid}`, body);
  },

  async apply(ctx: any, ev: any, verdict: string): Promise<void> {
    if (verdict !== '通过' && verdict !== '拒绝' && verdict !== '拉黑') return;
    await gqAudit.decide(ctx, {
      gid: gqTx.s(ev?.group_openid),
      uid: gqTx.s(ev?.member_openid),
      jid: gqTx.s(ev?.join_request_id),
      op: verdict === '通过' ? 'approve' : 'decline',
      blacklist: verdict === '拉黑',
    });
  },
};
