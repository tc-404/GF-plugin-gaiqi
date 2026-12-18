// gq_tz: 全插件统一按北京时间（Asia/Shanghai）拼日期时间。
// 不跟随宿主进程时区：每日限额跨天、验证截止、禁言到期、日志时间在任何机器上都是一个口径。
const FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
});

type Parts = { y: number; m: number; d: number; H: number; M: number; S: number };
const pad = (n: number): string => String(n).padStart(2, '0');

const partsOf = (d: Date): Parts => {
  const out: Record<string, number> = {};
  for (const p of FMT.formatToParts(d)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return {
    y: out.year ?? 0, m: out.month ?? 0, d: out.day ?? 0,
    H: out.hour ?? 0, M: out.minute ?? 0, S: out.second ?? 0,
  };
};

const toDate = (v: Date | number): Date => (v instanceof Date ? v : new Date(v));

export const gqTz = {
  // 数字按秒/毫秒自动判断（< 1e12 当秒），字符串走 Date.parse；解析不了返回 null
  date(v: unknown): Date | null {
    const s = v == null ? '' : String(v).trim();
    if (!s) return null;
    const n = Number(s);
    const t = Number.isFinite(n) ? (n < 1e12 ? n * 1000 : n) : Date.parse(s);
    return Number.isFinite(t) ? new Date(t) : null;
  },

  // 北京时间 YYYY-MM-DD：每日限额按这个跨天
  day(v: Date | number = new Date()): string {
    const p = partsOf(toDate(v));
    return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  },

  // 北京时间 YYYY-MM-DD HH:mm
  time(v: Date | number): string {
    const p = partsOf(toDate(v));
    return `${p.y}-${pad(p.m)}-${pad(p.d)} ${pad(p.H)}:${pad(p.M)}`;
  },

  // 北京时间 HH:mm
  clock(v: Date | number): string {
    const p = partsOf(toDate(v));
    return `${pad(p.H)}:${pad(p.M)}`;
  },

  // 北京时间 YYYY-MM-DD HH:mm:ss
  stamp(v: Date | number): string {
    const p = partsOf(toDate(v));
    return `${p.y}-${pad(p.m)}-${pad(p.d)} ${pad(p.H)}:${pad(p.M)}:${pad(p.S)}`;
  },

  // 北京时间周几（1=周一 … 7=周日）+ 当天分钟数，给禁言时段规则判断用
  weekMinute(v: Date | number = new Date()): { day: number; time: number } {
    const p = partsOf(toDate(v));
    const wd = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
    return { day: wd === 0 ? 7 : wd, time: p.H * 60 + p.M };
  },
};
