// gq_md: 入群申请卡片。头像、昵称、问答、时间各占一层，问答用引用承接。
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqUi } from './gq_ui.ts';

export const gqMd = {
  build(ev: any, ava: string, verdict = '', name = ''): string {
    const vi = ev?.verify_info || {};
    const uid = gqTx.s(ev?.member_openid || ev?.union_openid);
    const who = gqTx.name(name);
    const out: string[] = [gqUi.h2('入群申请'), ''];

    if (ava) out.push(`![#120px #120px](${ava})`);
    out.push(`**${who || '未命名申请人'}**${uid ? ' ' + gqUi.c(gqTx.short(uid)) : ''}`);

    const qa = Array.isArray(vi.review_qa_list) ? vi.review_qa_list : [];
    if (qa.length) {
      for (const q of qa) {
        out.push('', `**问** ${gqTx.md(q?.question) || '—'}`, gqUi.quote(gqTx.md(q?.answer) || '—'));
      }
    } else {
      out.push('', gqUi.quote(gqTx.md(vi.verify_message) || '没有可读的申请内容'));
    }

    out.push('', gqUi.row(gqTx.time(ev?.apply_at || ev?.timestamp), verdict ? gqUi.b(verdict) : ''));
    return gqUi.join(out);
  },
};
