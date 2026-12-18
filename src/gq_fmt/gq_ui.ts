// gq_ui: 消息排版原语。只负责拼装风格，不碰业务判断。
// 约定：整条消息按语义选排版，禁止所有消息套同一个骨架。
import { gqTx } from '../gq_util/gq_tx.ts';

export const gqUi = {
  gap: '\u200B',
  hr: '***',

  h1: (t: string): string => `# ${t}`,
  h2: (t: string): string => `## ${t}`,
  b: (t: string): string => `**${t}**`,
  c: (t: unknown): string => '`' + gqTx.s(t).replace(/`/g, '') + '`',
  link: (label: string, cmd: string): string => gqTx.link(label, cmd),
  // 群聊 @ 某人：只有 markdown 消息能带，id 必须是群成员的 member_openid；
  // 这是平台标签，不能过 gqTx.md（那边会把尖括号剥掉）
  at: (uid: unknown): string => {
    const id = gqTx.s(uid).replace(/[^0-9A-Za-z_-]/g, '');
    return id ? `<qqbot-at-user id="${id}" />` : '';
  },
  quote: (t: string): string => `> ${t}`,

  // 一排并列项，用中点隔开；空值自动丢
  row: (...cells: any[]): string => cells.filter((x) => gqTx.s(x)).join(' · '),

  // 行首标签 + 一排动作：标签后面是空格，不是分隔符
  label: (title: string, ...cells: any[]): string => `**${title}** ${gqUi.row(...cells)}`,

  ul: (items: string[]): string => items.filter(Boolean).map((x) => `- ${x}`).join('\n'),
  ol: (items: string[]): string => items.filter(Boolean).map((x, i) => `${i + 1}. ${x}`).join('\n'),

  // 代码块里的两列：CJK 按两个字符宽算，右边才对得齐
  w(s: string): number {
    return [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e7f ? 2 : 1), 0);
  },

  // width 传全表统一的最大列宽，各分区才会对在同一条竖线上
  cols(rows: [string, string][], gap = 2, width = 0): string[] {
    const max = Math.max(width, ...rows.map(([a]) => gqUi.w(a)));
    return rows.map(([a, b]) => a + ' '.repeat(Math.max(gap, max + gap - gqUi.w(a))) + b);
  },

  // QQ 里「文本紧跟列表」不会解析成列表，必须空一行；这里统一兜住，并压掉重复空行
  join(lines: string[]): string {
    const listRow = (s: string): boolean => /^(-{1,2} |\d+\. )/.test(s);
    const quoteRow = (s: string): boolean => /^> /.test(s);
    const out: string[] = [];
    for (const raw of lines) {
      if (raw == null || raw === false || raw === true) continue;
      for (const line of String(raw).split('\n')) {
        if (line === '') {
          if (out.length && out[out.length - 1] === '') continue;
          out.push('');
          continue;
        }
        const prev = out.length ? out[out.length - 1] : '';
        const needsGap = prev !== ''
          && ((listRow(line) && !listRow(prev)) || (quoteRow(line) && !quoteRow(prev)));
        if (needsGap) out.push('');
        out.push(line);
      }
    }
    while (out.length && out[out.length - 1] === '') out.pop();
    return out.join('\n');
  },

  lines(...parts: any[]): string {
    const arr: string[] = [];
    for (const p of parts) {
      if (p == null || p === false) continue;
      for (const l of String(p).split('\n')) arr.push(l);
    }
    return gqUi.join(arr);
  },
};
