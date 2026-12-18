// yz_menu: 验证侧的文字出口。菜单分组、规则成表、功能介绍进等宽块、回执一行。
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import type { gqYzCfg } from './yz_store.ts';

const B = gqUi.b;
const ln = (label: string, cmd: string): string => gqTx.link(label, 'rqyz' + cmd);
const dur = (sec: number): string => (sec >= 60 ? `${Math.round(sec / 60)} 分钟` : `${sec} 秒`);
const left = (sec: number): string => {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  return m ? `${m} 分 ${s % 60} 秒` : `${s} 秒`;
};

export const yzMenu = {
  done(text: string): string { return `✓ ${text}`; },
  bad(text: string): string { return `✕ ${text}`; },
  warn(text: string): string { return text ? `! ${text}` : ''; },

  param(field: string, hint: string, example: string): string {
    return gqUi.lines(`✕ ${field} · ${hint}`, `照这个写 ${gqUi.c(example)}`);
  },

  // full：本群是否收到过普通群消息。蓝字/直答靠它回答案，没收到过就得提醒权限
  text(c: gqYzCfg, full = true): string {
    const out: string[] = [];
    const pick = (...items: [string, string][]): string => gqUi.row(...items.map(([label, cmd]) => ln(label, cmd)));
    const opt = (label: string, ...items: [string, string][]): string => gqUi.quote(`${label}可选：${pick(...items)}`);
    out.push(gqUi.h2(`入群验证 · ${c.on ? '运行中' : '已关闭'}`), '');
    out.push(`**开关** ${ln(c.on ? '🟢' : '🔴', c.on ? '开关关' : '开关开')}（${c.on ? '开启' : '关闭'}）`);
    out.push(`**题目**：${B(c.mode)}`);
    out.push(`**交互**：${B(c.ext)}`);
    out.push(`**机会**：${B(c.tries + ' 次')} ${ln('修改', '次数')}`);
    out.push(`**限时**：${B(dur(c.timeout))} ${ln('修改', '时长')}`);
    out.push(`**失败处罚**：${B(c.failPunish)}`);
    out.push(`**超时处罚**：${B(c.timeoutPunish)}`);
    out.push(`**禁言时长**：${B(c.muteMin + ' 分钟')} ${ln('修改', '禁言分钟')}`);
    out.push(`**全员禁言**：${B(c.exemptAllShut ? '放行' : '照常验证')}`);
    out.push('', gqUi.hr, '');
    out.push(opt('题目', ['随机数字', '模式随机数字'], ['随机算式', '模式随机算式'], ['随机字母', '模式随机字母']));
    out.push(opt('交互', ['初始模式', '扩展初始模式'], ['蓝字交互', '扩展蓝字交互'], ['禁言按钮', '扩展禁言按钮']));
    out.push(opt('失败处罚', ['踢出', '失败处罚踢出'], ['禁言', '失败处罚禁言'], ['通报', '失败处罚通报']));
    out.push(opt('超时处罚', ['踢出', '超时处罚踢出'], ['禁言', '超时处罚禁言'], ['通报', '超时处罚通报']));
    out.push(opt('全员禁言', ['放行', '全员禁言放行开'], ['照常验证', '全员禁言放行关']));
    out.push('', gqUi.hr, '');
    out.push(pick(['规则', '规则'], ['待验', '待验'], ['功能介绍', '功能介绍']));
    if (!c.on) out.push('', '! 验证关着，新成员进群不会被拦');
    else if (c.ext !== '禁言按钮' && !full) {
      out.push('', '! 本群还没收到过普通群消息：蓝字/直答的答案可能收不到，去开放平台开「接收所有消息」');
    }
    return gqUi.join(out);
  },

  // 规则页：标题带题型，判词用引用说人话，明细一行一个事实
  rules(c: gqYzCfg, active: number, full = true, back = ln('返回菜单', '')): string {
    const what = c.mode === '随机算式' ? '一道算式' : c.mode === '随机字母' ? '四个字母' : '四位数字';
    const how = c.ext === '禁言按钮'
      ? '答案做成按钮，点对即通过并解禁'
      : c.ext === '蓝字交互'
        ? '答案以蓝字列出，点一下填框；直接发答案也算'
        : '只发题目，直接回答案';
    const out: string[] = [];
    out.push(gqUi.h2(`当前规则 · ${c.mode}`), '');
    out.push(gqUi.quote(`答对${what}才能进群，${c.tries} 次机会，${dur(c.timeout)}内完成`));
    out.push(gqUi.quote(`失败${c.failPunish}，超时${c.timeoutPunish}`));
    out.push('');
    out.push(`- **交互** ${how}`);
    out.push('- **答错** 撤回重发，题目不变，选项重排');
    out.push(`- **禁言时长** ${c.muteMin} 分钟 · 处罚选禁言时生效`);
    out.push(`- **全员禁言** ${c.exemptAllShut ? '放行 · 新成员直接进群，不出题' : '照常验证 · 全员禁言也照出题'}`);
    out.push(`- **收答案** ${c.ext === '禁言按钮'
      ? '按钮互动事件，不依赖普通群消息'
      : full ? '普通群消息（本群收到过）' : '普通群消息（还没收到过，确认开了「接收所有消息」）'}`);
    out.push(`- **待验** ${active} 人`);
    out.push('', back);
    return gqUi.join(out);
  },

  // 待验证名单：一行一个，头像 + 完整 openid + 取消验证蓝字
  wait(items: { uid: string; avatar: string; token: string }[], back = ln('返回菜单', '')): string {
    const out: string[] = [gqUi.h2(`待验证 · ${items.length} 人`), ''];
    if (!items.length) {
      out.push('暂无待验证成员');
    } else {
      for (const x of items) {
        const ava = x.avatar ? `![#32px #32px](${x.avatar}) ` : '';
        out.push(`${ava}${gqUi.c(x.uid)} ${ln('取消验证', '取消' + x.token)}`);
      }
    }
    out.push('', back);
    return gqUi.join(out);
  },

  // 功能介绍：命令参考放进等宽块，全表共用一条列线，右侧说明压在一行内
  manual(back = ln('返回菜单', '')): string {
    const blocks: { head: string; rows?: [string, string][]; prose?: string[]; tail?: string }[] = [
      {
        head: '【开关】',
        rows: [
          ['rqyz开关开', '开启验证'],
          ['rqyz开关关', '关闭验证'],
          ['rqyz全员禁言放行开', '全员禁言时直接放行'],
          ['rqyz全员禁言放行关', '全员禁言时照常验证'],
        ],
        tail: '默认放行；旧写法 rqyz免验开/关 仍可用',
      },
      {
        head: '【题目】',
        rows: [
          ['rqyz模式随机数字', '四位数字'],
          ['rqyz模式随机算式', '随机加减算式'],
          ['rqyz模式随机字母', '四位大小写字母'],
        ],
        tail: '算式题的答案是计算结果',
      },
      {
        head: '【交互】',
        rows: [
          ['rqyz扩展初始模式', '直接回答案'],
          ['rqyz扩展蓝字交互', '点蓝字，也可直接发答案'],
          ['rqyz扩展禁言按钮', '点对按钮即通过'],
        ],
        prose: [
          '蓝字和直答靠普通群消息回答案',
          '机器人须开「接收所有消息」，否则答了收不到',
          '开不了就用「禁言按钮」，走按钮事件不受影响',
        ],
        tail: '蓝字与按钮都是 12 个选项，排 3 行 4 列',
      },
      {
        head: '【参数】',
        rows: [
          ['rqyz次数5', '最多试 5 次'],
          ['rqyz时长300', '限时 300 秒'],
          ['rqyz禁言分钟60', '处罚禁言 60 分钟'],
        ],
        tail: '次数至少 1，时长至少 10 秒',
      },
      {
        head: '【处罚】',
        rows: [
          ['rqyz失败处罚踢出', '次数用完就踢'],
          ['rqyz失败处罚禁言', '次数用完就禁言'],
          ['rqyz失败处罚通报', '只提示，不处罚'],
          ['rqyz超时处罚踢出', '超时就踢（默认）'],
          ['rqyz超时处罚禁言', '超时就禁言'],
          ['rqyz超时处罚通报', '只提示，不处罚'],
        ],
        tail: '失败默认踢出',
      },
      {
        head: '【结果】',
        prose: [
          '答对：解除禁言（禁言按钮模式），清掉验证状态',
          '答错：撤回重发，题目和答案不变，选项位置重排',
          '过半还没答：再发一条带 @ 的提醒，题目照旧',
          '次数用完或超时：按处罚执行，并发一条通报',
          '待验点「取消验证」：停验证、撤题目、解禁',
          '验证期间被提为管理员：自动取消验证，不处罚',
          '插件重启：未到期的照常计时，过期只解禁',
          '退群：验证状态作废，旧题目撤回；再进群重出',
        ],
      },
      {
        head: '【查看】',
        rows: [
          ['rqyz规则', '当前配置'],
          ['rqyz待验', '待验证成员，可逐个取消'],
          ['rqyz功能介绍', '这份说明'],
        ],
      },
    ];

    const W = Math.max(...blocks.flatMap((b) => (b.rows || []).map((r) => gqUi.w(r[0]))));
    const L: string[] = ['rqyz · 入群验证功能介绍', '==========================', ''];
    L.push(
      '新成员进群要答对题目才留下，不处理加群申请',
      '机器人必须是管理员，不是就直接跳过',
      '群主、管理员、机器人自己不参与验证',
      '验证关着时什么都不做',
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
