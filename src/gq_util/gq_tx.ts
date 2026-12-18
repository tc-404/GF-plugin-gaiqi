// gq_tx: 文本归一与转义，所有输出先过这里
import { gqTz } from './gq_tz.ts';

export const gqTx = {
  s(v: unknown): string { return v == null ? '' : String(v).trim(); },

  url(v: unknown): string {
    const s = gqTx.s(v);
    return /^https?:\/\//i.test(s) ? s.replace(/^http:/i, 'https:') : '';
  },

  link(label: string, cmd: string): string {
    return `[${label}](mqqapi://aio/inlinecmd?command=${encodeURIComponent(cmd)}&enter=false&reply=false)`;
  },

  // 用户内容一律当纯文本：先拆掉能改结构的字符，再转义行内有语义的符号
  md(v: unknown): string {
    let s = gqTx.s(v)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\\/g, '')
      .replace(/[<>]/g, '')
      .slice(0, 200);
    s = s.replace(/([`*_[\]~])/g, '\\$1');
    s = s.replace(/^([#>+\-=|])/, '\\$1');
    return s;
  },

  // 昵称按纯文字显示：markdown 符号直接剔掉，不留反斜杠给人看
  name(v: unknown): string {
    return gqTx.s(v)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[<>\\`*_[\]~#|]/g, '')
      .slice(0, 40);
  },

  time(v: unknown): string {
    const d = gqTx.date(v);
    return d ? gqTz.time(d) : '—';
  },

  clock(v: unknown): string {
    const d = gqTx.date(v);
    return d ? gqTz.clock(d) : '—';
  },

  date(v: unknown): Date | null {
    return gqTz.date(v);
  },

  // openid 对人没有意义，只留尾部做区分
  short(v: unknown): string {
    const s = gqTx.s(v).replace(/[^0-9a-zA-Z]/g, '');
    return s ? '#' + s.slice(-6) : '';
  },
};
