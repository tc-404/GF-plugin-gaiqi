// yz_question: 随机数字/算式/字母题目与 3x4 选项
import { randomInt } from 'node:crypto';

const rand = (min: number, max: number): number => randomInt(min, max + 1);

const shuffle = <T>(arr: T[]): T[] => {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rand(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const uniq = (arr: string[], answer: string): string[] => {
  const seen = new Set<string>([answer]);
  const out: string[] = [];
  for (const x of arr) {
    if (!seen.has(x)) { seen.add(x); out.push(x); }
    if (out.length >= 11) break;
  }
  return out;
};

export const yzQuestion = {
  make(mode: string): { question: string; answer: string } {
    if (mode === '随机字母') {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
      let answer = '';
      for (let i = 0; i < 4; i++) answer += chars[rand(0, chars.length - 1)];
      return { question: answer, answer };
    }
    if (mode === '随机算式') {
      const count = rand(1, 5);
      let cur = rand(1, 9999);
      let question = String(cur);
      for (let i = 0; i < count; i++) {
        const op = rand(0, 1) ? '+' : '-';
        const n = rand(1, 9999);
        question += op + n;
        cur = op === '+' ? cur + n : cur - n;
      }
      return { question: question + '=?', answer: String(cur) };
    }
    const answer = String(rand(1000, 9999));
    return { question: answer, answer };
  },

  options(answer: string, mode: string): string[] {
    const pool: string[] = [];
    if (mode === '随机字母') {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
      while (pool.length < 40) {
        let s = '';
        for (let i = 0; i < 4; i++) s += chars[rand(0, chars.length - 1)];
        pool.push(s);
      }
    } else if (mode === '随机算式') {
      const base = Number(answer) || 0;
      for (let i = 0; i < 40; i++) pool.push(String(base + rand(-50, 50)));
    } else {
      for (let i = 0; i < 40; i++) pool.push(String(rand(1000, 9999)));
    }
    return shuffle([answer, ...uniq(pool, answer)]);
  },

  rows(options: string[], link?: (label: string, index: number) => string): string[] {
    const rows: string[] = [];
    for (let r = 0; r < 3; r++) {
      const cells: string[] = [];
      for (let c = 0; c < 4; c++) {
        const i = r * 4 + c;
        const label = options[i] ?? '—';
        cells.push(link ? link(label, i) : label);
      }
      rows.push(cells.join(' · '));
    }
    return rows;
  },

  keyboard(options: string[], token: string): any {
    const rows = [];
    for (let r = 0; r < 3; r++) {
      const buttons = [];
      for (let c = 0; c < 4; c++) {
        const i = r * 4 + c;
        buttons.push({
          id: 'yz' + token + i,
          render_data: { label: String(options[i] ?? '—').slice(0, 10), style: 1 },
          action: { type: 1, permission: { type: 2 }, data: 'yz' + token + i },
        });
      }
      rows.push({ buttons });
    }
    return { content: { rows } };
  },
};
