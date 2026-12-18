// gq_menu: 审核侧的全部文字出口。
// 回执只占一到两行，菜单按组排，规则按数据排，功能介绍进等宽块——四种形态各走各的。
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqUi } from './gq_ui.ts';

const B = gqUi.b;
const ln = (label: string, cmd: string): string => gqTx.link(label, 'rqsh' + cmd);

const num = (v: any): number => Number(v) || 0;
const cnt = (v: any): number => (Array.isArray(v) ? v.filter((x: any) => gqTx.s(x)).length : 0);
const modeOf = (r: any): string => (gqTx.s(r?.mode) === '答案' ? '答案' : '字数');
const failOf = (r: any): string => {
  const f = gqTx.s(r?.fail);
  return f === '拉黑' ? '拒绝并拉黑' : f === '人工' ? '人工' : '拒绝';
};

export const gqMenu = {
  // 配置回执：一行讲完结果，必要时补一句风险提示
  done(text: string, note = ''): string {
    return gqUi.lines(`✓ ${text}`, note);
  },

  bad(text: string): string {
    return `✕ ${text}`;
  },

  // 参数缺失：错在哪、怎么写，两行封顶
  param(field: string, hint: string, example: string): string {
    return gqUi.lines(`✕ ${field} · ${hint}`, `照这个写 ${gqUi.c(example)}`);
  },

  // 只在配置真的会咬人的时候提示，不做装饰
  note(r: any): string {
    if (!r?.on) return '';
    const tips: string[] = [];
    if (modeOf(r) === '答案' && cnt(r.ans) + cnt(r.fuzzy) === 0) {
      tips.push('答案库是空的，所有申请都会按' + failOf(r) + '处理');
    } else if (modeOf(r) === '字数' && num(r.len) === 0) {
      tips.push('门槛 0 字 = 有申请就同意');
    }
    return tips.map((t) => `! ${t}`).join('\n');
  },

  text(r: any): string {
    const on = !!r?.on;
    const mode = modeOf(r);
    const min = num(r.len);
    const daily = num(r.daily);
    const pick = (...items: [string, string][]): string => gqUi.row(...items.map(([label, cmd]) => ln(label, cmd)));
    const out: string[] = [];
    out.push(gqUi.h2(`入群审核 · ${on ? '运行中' : '已关闭'}`), '');
    out.push(`**开关** ${ln(on ? '🟢' : '🔴', on ? '开关关' : '开关开')}（${on ? '开启' : '关闭'}）`);
    out.push(`**模式**：${B(mode + '模式')}`);
    if (mode === '答案') {
      out.push(`**精准答案**：${B(cnt(r.ans) + ' 条')} · ${pick(['新增', '精准答案'], ['删除', '删精准答案'], ['清空', '清精准答案'])}`);
      out.push(`**模糊答案**：${B(cnt(r.fuzzy) + ' 条')} · ${pick(['新增', '模糊答案'], ['删除', '删模糊答案'], ['清空', '清模糊答案'])}`);
    } else {
      out.push(`**字数门槛**：${B(min === 0 ? '不限' : min + ' 字')} · ${ln('修改', '字数')}${min === 0 ? '（有申请就通过）' : ''}`);
    }
    out.push(`**不符处理**：${B(failOf(r))}`);
    out.push(`**每日上限**：${B(daily === 0 ? '不限' : '每人 ' + daily + ' 次')} · ${ln('修改', '每日')}`);
    out.push(`**过滤词**：${B(cnt(r.filters) + ' 条')} · ${pick(['新增', '过滤'], ['删除', '删过滤'], ['清空', '清过滤'])}`);
    out.push('', gqUi.hr, '');
    out.push(gqUi.quote(`模式可选：${pick(['字数模式', '模式字数'], ['答案模式', '模式答案'])}`));
    out.push(gqUi.quote(`不符处理可选：${pick(['拒绝', '处理拒绝'], ['拒绝并拉黑', '处理拉黑'], ['人工', '处理人工'])}`));
    out.push('', gqUi.hr, '');
    out.push(pick(['规则', '列表'], ['待审', '待审'], ['功能介绍', '功能介绍']));

    const note = gqMenu.note(r);
    if (!on) out.push('', '! 审核关着，申请进来不会有任何动作');
    else if (note) out.push('', note);
    return gqUi.join(out);
  },

  // 规则页：引用两行判词，下面是逐条规格，一行一项、动作跟在项尾
  list(r: any, back = ln('返回菜单', '')): string {
    const mode = modeOf(r);
    const min = num(r.len);
    const daily = num(r.daily);
    const ansN = cnt(r.ans);
    const fzN = cnt(r.fuzzy);
    const flN = cnt(r.filters);
    const out: string[] = [];

    out.push(gqUi.h2(`当前规则 · ${mode === '答案' ? '答案模式' : '字数模式'}`), '');

    out.push(gqUi.quote(mode === '答案'
      ? (ansN + fzN ? '命中任意一条答案放行' : '答案库是空的，所有申请都会被拦下')
      : (min > 0 ? `答案满 ${min} 个字放行` : '有申请就直接放行，不看答案')));
    out.push(gqUi.quote(`不够条件的按「${failOf(r)}」处理`));
    out.push('');

    if (mode === '答案') {
      out.push(gqUi.label('精准答案', `${ansN} 条`, ln('新增', '精准答案'), ln('清空', '清精准答案')));
      out.push(gqMenu.items(r.ans, '删精准答案'));
      out.push('');
      out.push(gqUi.label('模糊答案', `${fzN} 条`, ln('新增', '模糊答案'), ln('清空', '清模糊答案')));
      out.push(gqMenu.items(r.fuzzy, '删模糊答案'));
      out.push('', gqUi.hr, '');
    } else {
      out.push(gqMenu.item('字数门槛', `${min} 字`, ln('修改', '字数')));
      out.push(gqMenu.item('答案库', `${ansN + fzN} 条`, '字数模式下不读'));
    }

    out.push(gqMenu.item('每日上限', daily === 0 ? '不限' : `每人 ${daily} 次`, ln('修改', '每日')));
    out.push(gqMenu.item('过滤词', `${flN} 条`, ln('新增', '过滤'), ln('清空', '清过滤')));
    if (flN) out.push(gqMenu.items(r.filters, '删过滤'));

    out.push('', back);
    return gqUi.join(out);
  },

  // 一条规格：项目符号 + 加粗字段 + 当前值 + 动作
  item(field: string, value: string, ...acts: string[]): string {
    return `- **${field}** ${gqUi.row(value, ...acts)}`;
  },

  // 一条规则一行，带删除蓝字；超过 8 条就折叠
  items(v: any, key: string, max = 8): string {
    const arr = Array.isArray(v) ? v.filter((x: any) => gqTx.s(x)) : [];
    if (!arr.length) return '暂无';
    const rows = arr.slice(0, max).map((c: any) => `- ${gqTx.md(c)} · ${ln('删除', key + c)}`);
    if (arr.length > max) rows.push(`- 还有 ${arr.length - max} 条，去菜单里清空或逐条删`);
    return gqUi.join(rows);
  },

  // 功能介绍：命令参考放进等宽块，全表共用一条列线，右侧说明压在一行内
  manual(back = ln('返回菜单', '')): string {
    const blocks: { head: string; rows?: [string, string][]; prose?: string[]; tail?: string }[] = [
      {
        head: '【开关】',
        rows: [['rqsh开关开', '开始审核'], ['rqsh开关关', '停止审核，不再发消息']],
        tail: '默认关',
      },
      {
        head: '【判定】',
        rows: [
          ['rqsh模式字数', '字数模式（默认）'],
          ['rqsh模式答案', '答案模式'],
          ['rqsh字数10', '答案满 10 字才过'],
          ['rqsh精准答案<内容>', '完全相等才通过'],
          ['rqsh模糊答案<内容>', '包含就通过'],
          ['rqsh删精准答案<内容>', '删掉一条'],
          ['rqsh删模糊答案<内容>', '删掉一条'],
          ['rqsh清精准答案', '清空全部'],
          ['rqsh清模糊答案', '清空全部'],
        ],
        tail: '字数填 0 = 有申请就通过；答案可加多条',
      },
      {
        head: '【不符处理】',
        rows: [
          ['rqsh处理拒绝', '直接拒绝（默认）'],
          ['rqsh处理拉黑', '拒绝并加入黑名单'],
          ['rqsh处理人工', '发卡片等群主点'],
        ],
      },
      {
        head: '【人工卡片】',
        prose: [
          '点同意 / 拒绝后，输入框里填的是随机 ID',
          '这个 ID 不是指令，发出去才会执行',
          '必须回到申请所在的群，群主或管理员发才生效',
          'ID 30 分钟有效，点一个另一个立即失效',
          '拒绝可在 ID 后直接跟理由：abc12345不符合群规',
        ],
      },
      {
        head: '【每日上限】',
        rows: [['rqsh每日6', '同一人当天最多 6 次'], ['rqsh每日0', '不限次数（默认）']],
        tail: '超出按不符处理，0 = 不限',
      },
      {
        head: '【过滤词】',
        rows: [
          ['rqsh过滤词<内容>', '新增一条'],
          ['rqsh删过滤词<内容>', '删掉一条'],
          ['rqsh清过滤词', '全部清空'],
        ],
        tail: '命中过滤词直接按不符处理，且不占每日次数',
      },
      {
        head: '【查看】',
        rows: [
          ['rqsh规则', '当前生效规则'],
          ['rqsh待审', '待审申请，每页 5 条'],
          ['rqsh功能介绍', '这份说明'],
        ],
      },
    ];

    const W = Math.max(...blocks.flatMap((b) => (b.rows || []).map((r) => gqUi.w(r[0]))));
    const L: string[] = ['rqsh · 入群审核功能介绍', '==========================', ''];
    L.push(
      '只有群主和管理员能改，普通成员发了也不响应',
      '指令不分大小写',
      '蓝字点一下只填进输入框，还要手动发送',
      '机器人必须是群管理员，审批接口才生效',
      '',
    );
    for (const b of blocks) {
      L.push(b.head);
      if (b.rows) L.push(...gqUi.cols(b.rows, 2, W));
      if (b.prose) L.push(...b.prose);
      if (b.tail) L.push(b.tail);
      L.push('');
    }
    while (L[L.length - 1] === '') L.pop();

    return [gqUi.h2('功能介绍'), '', '```text', L.join('\n'), '```', '', back].join('\n');
  },
};
