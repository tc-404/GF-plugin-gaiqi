// gq_cmd: rqsh 指令：普通成员只可看菜单 / 功能介绍（canRead）；
// 规则/列表、待审列表与翻页、页脚回、改配置和审批都只认群主/管理员/最高管理员（canManage）。
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqPerm } from '../gq_util/gq_perm.ts';
import { gqStore } from '../gq_util/gq_store.ts';
import { gqBack } from '../gq_util/gq_back.ts';
import { gqMenu } from '../gq_fmt/gq_menu.ts';
import { gqPending } from '../gq_util/gq_pending.ts';
import { gqAudit } from './gq_audit.ts';
import { gqWait } from './gq_wait.ts';
import { gqSend } from './gq_send.ts';

const gqModes = ['答案', '字数'];

export const gqCmd = {
  async handle(ctx: any, ev: any): Promise<void> {
    if (!ev) return;
    if (ev.t !== 'GROUP_AT_MESSAGE_CREATE' && ev.t !== 'GROUP_MESSAGE_CREATE') return;

    let text = gqTx.s(ev?.content).replace(/^(?:<@!?[^>]*>\s*)+/, '').replace(/^\//, '').trim();
    const gid = gqTx.s(ev?.group_openid);
    if (!gid) return;
    const reply = (msg: string): Promise<void> => gqSend.md(ctx, gid, msg);

    // 带页脚的消息：先领口令再发，发出后把消息 id 绑到口令上
    const page = async (build: (back: string) => string): Promise<void> => {
      const b = gqBack.make(gid, 'rqsh');
      const res = await gqSend.md(ctx, gid, build(b.link));
      gqBack.bind(b.token, gqSend.id(res));
    };

    // 点页脚：撤回那一屏，再把菜单重新摆出来（管理操作，普通成员不可用）
    const backHit = text.match(/^rqsh回([0-9a-f]{8})$/i);
    if (backHit) {
      if (!gqPerm.canManage(ctx, ev)) return;
      const it = gqBack.take(backHit[1]);
      if (it && it.gid === gid && it.mid) await gqSend.recall(ctx, gid, it.mid);
      return reply(gqMenu.text(gqStore.get(ctx, gid)));
    }

    // 只认真正发出过的 ID；「1044164606 谁退群了」这类数字消息不算
    const tokenHit = text.match(/^([0-9a-f]{8})([\s\S]*)$/i);
    if (tokenHit && gqPending.known(tokenHit[1])) {
      // 人工口令是审批申请的特权操作：普通成员拿到口令也执行不了，保持原机制静默忽略
      if (!gqPerm.canManage(ctx, ev)) return;
      const hit = gqPending.take(tokenHit[1].toLowerCase());
      if (!hit) return reply(gqMenu.bad('这个 ID 无效、已过期，或者已经被处理过了'));
      if (gqTx.s(ev?.group_openid) !== hit.gid) {
        gqPending.back(hit);
        return reply(gqMenu.bad('这个 ID 不是本群的申请'));
      }
      const reason = tokenHit[2].trim();
      try {
        await gqAudit.decide(ctx, { ...hit, reason });
      } catch (e) {
        gqPending.back(hit);
        throw e;
      }
      if (hit.op === 'approve') return reply(gqMenu.done('已同意申请'));
      return reply(gqMenu.done(`已拒绝申请${reason ? ' · 理由：' + gqTx.md(reason) : ''}`));
    }
    if (!/^rqsh/i.test(text)) return;

    text = text.slice(4).replace(/^[\s:：]*/, '').trim();
    const compact = text.replace(/\s+/g, '');
    const take = (key: string): string => gqTx.s(text.slice(key.length).replace(/^[\s:：]*/, '')).trim();
    const canRead = gqPerm.canRead(ctx, ev);
    const canManage = gqPerm.canManage(ctx, ev);

    if (!text || /^菜单$/i.test(compact)) { if (!canRead) return; return reply(gqMenu.text(gqStore.get(ctx, gid))); }
    if (compact === '功能介绍' || compact === '说明书') { if (!canRead) return; return page((b) => gqMenu.manual(b)); }
    // 以下规则/列表、待审列表与翻页、改配置都是管理操作：普通成员只保留菜单和功能介绍
    if (!canManage) return;
    if (compact === '列表' || compact === '规则') return page((b) => gqMenu.list(gqStore.get(ctx, gid), b));
    const waitKey = gid + gqTx.s(ev?.author?.member_openid);
    const paged = async (action: 'start' | 'prev' | 'next'): Promise<void> => {
      const b = gqBack.make(gid, 'rqsh');
      const res = await gqSend.md(ctx, gid, await gqWait.list(ctx, gid, waitKey, action, b.link));
      gqBack.bind(b.token, gqSend.id(res));
    };
    if (compact === '待审') return paged('start');
    if (compact === '待审上一页') return paged('prev');
    if (compact === '待审下一页') return paged('next');

    if (compact.startsWith('模式')) {
      const m = compact.slice(2);
      if (!m || !gqModes.includes(m)) return reply(gqMenu.param('模式', '从答案 / 字数里选一个', 'rqsh模式答案'));
      return reply(gqStore.edit(ctx, gid, (r) => {
        const old = gqTx.s(r.mode) === '答案' ? '答案' : '字数';
        r.mode = m;
        return gqMenu.done(old === m ? `模式本来就是${m}` : `模式 ${old} → ${m}`, gqMenu.note(r));
      }));
    }
    if (compact.startsWith('处理')) {
      const v = compact.slice(2);
      const f = v === '拒绝' ? '拒绝' : (v === '拉黑' || v === '拒绝并拉黑') ? '拉黑' : (v === '人工' || v === '人工处理') ? '人工' : '';
      if (!f) return reply(gqMenu.param('不符处理', '从 拒绝 / 拒绝并拉黑 / 人工 里选一个', 'rqsh处理拒绝'));
      return reply(gqStore.edit(ctx, gid, (r) => {
        const label = f === '拉黑' ? '拒绝并拉黑' : f;
        r.fail = f;
        return gqMenu.done(`不符处理：${label}`, gqMenu.note(r));
      }));
    }
    if (compact === '清精准答案') {
      return reply(gqStore.edit(ctx, gid, (r) => {
        r.ans = [];
        return gqMenu.done('精准答案已清空', gqMenu.note(r));
      }));
    }
    if (text.startsWith('删精准答案')) {
      const v = take('删精准答案');
      if (!v) return reply(gqMenu.param('删精准答案', '后面跟要删的那条原文', 'rqsh删精准答案甲'));
      return reply(gqStore.edit(ctx, gid, (r) => {
        const i = r.ans.indexOf(v);
        if (i < 0) return gqMenu.bad(`精准答案里没有「${gqTx.md(v)}」，发 rqsh规则 看现有的`);
        r.ans.splice(i, 1);
        return gqMenu.done(`已删掉精准答案：${gqTx.md(v)}`);
      }));
    }
    if (text.startsWith('精准答案')) {
      const v = take('精准答案');
      if (!v) return reply(gqMenu.param('精准答案', '后面跟答案原文', 'rqsh精准答案甲'));
      return reply(gqStore.edit(ctx, gid, (r) => {
        if (r.ans.includes(v)) return gqMenu.done(`精准答案里本来就有：${gqTx.md(v)}`);
        r.ans.push(v);
        return gqMenu.done(`已加入精准答案：${gqTx.md(v)}`);
      }));
    }
    if (compact.startsWith('字数')) {
      const raw = compact.slice(2);
      if (!/^\d+$/.test(raw)) return reply(gqMenu.param('字数', '后面跟数字，0 表示有申请就同意', 'rqsh字数10'));
      const n = Number(raw);
      return reply(gqStore.edit(ctx, gid, (r) => {
        const old = Number(r.len) || 0;
        r.len = n;
        return gqMenu.done(`字数门槛 ${old} → ${n}`, gqMenu.note(r));
      }));
    }
    if (compact.startsWith('每日')) {
      const raw = compact.slice(2);
      if (!/^\d+$/.test(raw)) return reply(gqMenu.param('每日上限', '后面跟数字，0 表示不限', 'rqsh每日6'));
      const n = Number(raw);
      return reply(gqStore.edit(ctx, gid, (r) => {
        const old = Number(r.daily) || 0;
        r.daily = n;
        return gqMenu.done(`每日上限 ${old} → ${n}`);
      }));
    }
    if (compact.startsWith('开关')) {
      const v = compact.slice(2);
      if (v !== '开' && v !== '开启' && v !== '关' && v !== '关闭') return reply(gqMenu.param('开关', '写开或关', 'rqsh开关开'));
      const on = v === '开' || v === '开启';
      return reply(gqStore.edit(ctx, gid, (r) => {
        const was = !!r.on;
        r.on = on;
        if (was === on) return gqMenu.done(`审核本来就是${on ? '开' : '关'}的`);
        return gqMenu.done(`审核已${on ? '开启' : '关闭'}`, gqMenu.note(r));
      }));
    }

    // keys 允许写多种叫法（过滤 / 过滤词）：长键先匹配，否则「过滤词X」会被当成「过滤」+「词X」
    const listOp = (keys: string[], del: boolean, clear: boolean, field: 'fuzzy' | 'filters', label: string): Promise<void> | null => {
      const pool = [...keys].sort((a, b) => b.length - a.length);
      const hit = (test: (k: string) => boolean): string => pool.find(test) || '';

      if (clear) {
        const key = hit((k) => compact === k);
        if (key) {
          return reply(gqStore.edit(ctx, gid, (r) => {
            r[field] = [];
            return gqMenu.done(`${label}已清空`, gqMenu.note(r));
          }));
        }
      }
      if (del) {
        const key = hit((k) => text.startsWith(k));
        if (key) {
          const v = take(key);
          if (!v) return reply(gqMenu.param(label, '后面跟要删的那条原文', `rqsh${key}甲`));
          return reply(gqStore.edit(ctx, gid, (r) => {
            const i = r[field].indexOf(v);
            if (i < 0) return gqMenu.bad(`${label}里没有「${gqTx.md(v)}」，发 rqsh规则 看现有的`);
            r[field].splice(i, 1);
            return gqMenu.done(`已删掉${label}：${gqTx.md(v)}`);
          }));
        }
      }
      if (!del && !clear) {
        const key = hit((k) => text.startsWith(k));
        if (key) {
          const v = take(key);
          if (!v) return reply(gqMenu.param(label, '后面跟内容原文', `rqsh${key}甲`));
          return reply(gqStore.edit(ctx, gid, (r) => {
            if (r[field].includes(v)) return gqMenu.done(`${label}里本来就有：${gqTx.md(v)}`);
            r[field].push(v);
            return gqMenu.done(`已加入${label}：${gqTx.md(v)}`, field === 'fuzzy' ? gqMenu.note(r) : '');
          }));
        }
      }
      return null;
    };

    const out = listOp(['清模糊答案'], false, true, 'fuzzy', '模糊答案') ?? listOp(['删模糊答案'], true, false, 'fuzzy', '模糊答案')
      ?? listOp(['模糊答案'], false, false, 'fuzzy', '模糊答案') ?? listOp(['清过滤', '清过滤词'], false, true, 'filters', '过滤词')
      ?? listOp(['删过滤', '删过滤词'], true, false, 'filters', '过滤词') ?? listOp(['过滤', '过滤词'], false, false, 'filters', '过滤词');
    if (out) return out;
    return reply(gqMenu.bad('没有这个指令 · 发 rqsh 看菜单'));
  },
};
