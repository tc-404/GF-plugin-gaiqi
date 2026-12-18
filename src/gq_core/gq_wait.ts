// gq_wait: 拉取待审申请，一人一块卡片，底部翻页
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqAva } from '../gq_fmt/gq_ava.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { gqPending } from '../gq_util/gq_pending.ts';

type gqPage = { cursors: string[]; index: number };
const navLink = (label: string, cmd: string): string => gqTx.link(label, 'rqsh' + cmd);

export const gqWait = {
  pages: new Map<string, gqPage>(),

  async fetch(ctx: any, gid: string, limit = 5, cursor = ''): Promise<{ list: any[]; next_cursor: string }> {
    const url = `/v2/groups/${gid}/join_request_list?limit=${limit}&cursor=${encodeURIComponent(cursor)}`;
    const res: any = await ctx.actions.call(url, { __method: 'GET' });
    const data = res?.data ?? res;
    return { list: Array.isArray(data?.list) ? data.list : [], next_cursor: gqTx.s(data?.next_cursor) };
  },

  async name(ctx: any, gid: string, ev: any): Promise<string> {
    try {
      const jid = gqTx.s(ev?.join_request_id);
      const uid = gqTx.s(ev?.member_openid);
      const data = await gqWait.fetch(ctx, gid, 50);
      const hit = data.list.find((x: any) => (jid && gqTx.s(x?.join_request_id) === jid) || (uid && gqTx.s(x?.member_openid) === uid));
      return gqTx.name(hit?.username) || '';
    } catch { return ''; }
  },

  card(ctx: any, gid: string, it: any): string {
    const uid = gqTx.s(it?.member_openid);
    const jid = gqTx.s(it?.join_request_id);
    const vi = it?.verify_info || {};
    const qa = Array.isArray(vi.review_qa_list) ? vi.review_qa_list[0] : null;
    const answer = gqTx.md(qa?.answer ?? vi.verify_message);
    const ava = gqAva.url(ctx, { member_openid: uid });
    const tokens = gqPending.add(gid, uid, jid, false);

    const rows: string[] = [];
    if (ava) rows.push(`![#48px #48px](${ava})`);
    rows.push(`**${gqTx.name(it?.username) || '未命名申请人'}**${uid ? ' ' + gqUi.c(gqTx.short(uid)) : ''}`);
    rows.push(answer ? gqUi.quote(answer) : '> 没填申请内容');
    rows.push(gqTx.time(it?.apply_at));
    rows.push(gqUi.row(gqTx.link('同意', tokens.yes), gqTx.link('拒绝', tokens.no)));
    return gqUi.join(rows);
  },

  async list(ctx: any, gid: string, key: string, action: 'start' | 'next' | 'prev' = 'start', back = navLink('返回菜单', '')): Promise<string> {
    let st = gqWait.pages.get(key);
    if (!st || action === 'start') st = { cursors: [''], index: 0 };
    else if (action === 'next') {
      // 只认已经拿到过的下一页游标：旧消息里的「下一页」点到头就停在最后一页，
      // 不能拿 undefined 当空 cursor 又拉回第一页
      if (st.index + 1 < st.cursors.length) st.index += 1;
      else st.index = Math.max(0, st.cursors.length - 1);
    }
    else st.index = Math.max(0, st.index - 1);

    let data: { list: any[]; next_cursor: string };
    try {
      data = await gqWait.fetch(ctx, gid, 5, st.cursors[st.index] || '');
    } catch (err: any) {
      return gqUi.lines('✕ 拉取待审失败 · ' + gqTx.md(err?.message || err), '', gqWait.nav(st, false, back));
    }
    if (!data.list.length && action === 'next' && st.index > 0) {
      st.index -= 1;
      data = await gqWait.fetch(ctx, gid, 5, st.cursors[st.index] || '');
    }

    const nextCur = gqTx.s(data.next_cursor);
    const curCur = st.cursors[st.index] || '';
    let hasNext = false;
    if (nextCur && nextCur !== curCur) {
      try { hasNext = (await gqWait.fetch(ctx, gid, 1, nextCur)).list.length > 0; } catch { hasNext = false; }
    }
    if (hasNext && st.cursors.length <= st.index + 1) st.cursors.push(nextCur);
    if (gqWait.pages.size > 50) gqWait.pages.clear();
    gqWait.pages.set(key, st);

    const title = gqUi.h2(`待审 · 第 ${st.index + 1} 页`);
    if (!data.list.length) {
      return gqUi.lines(title, '', '暂无待审申请', '', gqWait.nav(st, hasNext, back));
    }
    const cards = data.list.map((it: any) => gqWait.card(ctx, gid, it));
    return gqUi.lines(title, '', cards.join('\n\n***\n\n'), '', gqUi.hr, '', gqWait.nav(st, hasNext, back));
  },

  nav(st: gqPage, hasNext: boolean, back = navLink('返回菜单', '')): string {
    const cells: string[] = [];
    if (st.index > 0) cells.push(navLink('上一页', '待审上一页'));
    if (hasNext) cells.push(navLink('下一页', '待审下一页'));
    cells.push(back);
    return gqUi.row(...cells);
  },
};
