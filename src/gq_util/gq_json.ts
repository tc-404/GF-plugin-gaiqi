// gq_json: 带缓存的 JSON 读写。配置/会话落在 dataPath，热路径上每条消息都要读，
// 不能每次都 readFileSync + JSON.parse；按 mtime + size 判断文件有没有被外部改过。
// 命中缓存后 1 秒内不再 statSync（文件不存在也缓存，避免热路径反复 ENOENT），
// 外部改文件最多延迟 1 秒生效；本进程 write() 直接刷新缓存，写完立刻可读。
// 写盘走「临时文件 + rename」原子替换，避免进程中断/磁盘满把配置截成半截 JSON；
// 读失败只返回 fallback，不再让下一次写入把原文件覆盖成空对象。
import fs from 'node:fs';
import path from 'node:path';

type Entry = { exists: boolean; mtimeMs: number; size: number; data: any; checkedAt: number };
const cache = new Map<string, Entry>();
const STAT_TTL_MS = 1000;
const CACHE_MAX = 500;

const remember = (file: string, e: Entry): void => {
  if (cache.size >= CACHE_MAX && !cache.has(file)) {
    const first = cache.keys().next().value;
    if (first) cache.delete(first);
  }
  cache.set(file, e);
};

const gone = (file: string, now: number): void => {
  remember(file, { exists: false, mtimeMs: 0, size: 0, data: null, checkedAt: now });
};

export const gqJson = {
  read<T>(file: string, fallback: () => T, opts?: { fresh?: boolean }): T {
    if (!file) return fallback();
    const now = Date.now();
    const hit = cache.get(file);
    if (!opts?.fresh && hit && now - hit.checkedAt < STAT_TTL_MS) {
      return hit.exists ? (hit.data as T) : fallback();
    }
    let st: fs.Stats;
    try { st = fs.statSync(file); } catch {
      gone(file, now);
      return fallback();
    }
    if (hit && hit.exists && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
      hit.checkedAt = now;
      return hit.data as T;
    }
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      remember(file, { exists: true, mtimeMs: st.mtimeMs, size: st.size, data, checkedAt: now });
      return data as T;
    } catch {
      // 损坏的文件 1 秒内不反复重读，之后再看有没有被修好
      gone(file, now);
      return fallback();
    }
  },

  write(file: string, data: unknown): void {
    if (!file) return;
    const text = JSON.stringify(data);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
    try {
      fs.writeFileSync(tmp, text, 'utf8');
      try {
        fs.renameSync(tmp, file); // 同目录原子替换：读方只会看到旧文件或完整的新文件
      } catch {
        // Windows 上目标被杀毒/索引短暂占用时 rename 可能失败：退回直接写，至少不丢这次改动
        fs.writeFileSync(file, text, 'utf8');
        try { fs.rmSync(tmp, { force: true }); } catch { /* 清理失败不影响写入 */ }
      }
    } catch (e) {
      try { fs.rmSync(tmp, { force: true }); } catch { /* 同上 */ }
      throw e;
    }
    const now = Date.now();
    try {
      const st = fs.statSync(file);
      remember(file, { exists: true, mtimeMs: st.mtimeMs, size: st.size, data, checkedAt: now });
    } catch {
      remember(file, { exists: true, mtimeMs: -1, size: Buffer.byteLength(text), data, checkedAt: now });
    }
  },

  clear(): void { cache.clear(); },
};
