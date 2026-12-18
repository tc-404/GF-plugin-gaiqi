// gq_manual: 人工处理卡片，蓝色文字链填入随机 ID
import { gqMd } from '../gq_fmt/gq_md.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqPending } from '../gq_util/gq_pending.ts';

export const gqManual = {
  card(ev: any, ava: string, name = ''): string {
    const tokens = gqPending.add(
      gqTx.s(ev?.group_openid),
      gqTx.s(ev?.member_openid),
      gqTx.s(ev?.join_request_id),
      false,
    );
    const links = gqUi.row(gqTx.link('同意', tokens.yes), gqTx.link('拒绝', tokens.no));
    return gqUi.lines(gqMd.build(ev, ava, '人工处理', name), '', links);
  },
};
