import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.dirname(fileURLToPath(import.meta.url));

// esbuild / adm-zip 本地构建时从 kakake 宿主解析（插件本体运行时不需要它们）。
// 宿主目录不再写死：优先读环境变量 KAKAKE_ROOT，否则从插件目录逐级向上找同级的 kakake/。
// 本仓库布局：插件源码/官方 - 钙妻 与 kakake/ 同在 MK15 下，逐级向上即可命中。
// GitHub Actions 等没有宿主的干净环境：改用本仓库 devDependencies 的 esbuild 打包，
// 跳过解析器重建（沿用仓库内已提交的 src/gq_core/kakake-parse.mjs）和宿主部署，
// 只产出 dist/，由 pack.py 打成带版本号的 Release 附件（GF-plugin-钙妻-v<version>.zip）。
const isKakake = (dir) => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    if (pkg?.name !== 'kakake') return false;
  } catch { return false; }
  return fs.existsSync(path.join(dir, 'src', 'tools', 'media', 'parse-media.ts'))
    && fs.existsSync(path.join(dir, 'node_modules', 'esbuild'))
    && fs.existsSync(path.join(dir, 'node_modules', 'adm-zip'));
};

// 找不到宿主返回空串（不抛错）：本地有宿主走原完整流程，CI 无宿主走精简流程
const findKakake = () => {
  const seen = new Set();
  const check = (dir) => {
    const abs = path.resolve(dir);
    if (seen.has(abs)) return '';
    seen.add(abs);
    return isKakake(abs) ? abs : '';
  };

  const env = String(process.env.KAKAKE_ROOT || '').trim();
  if (env) {
    const hit = check(env);
    if (hit) return hit;
  }

  // 插件目录自身、兄弟目录，以及逐级向上的祖先目录下的 kakake
  let dir = root;
  for (let i = 0; i < 8; i++) {
    for (const candidate of [path.join(dir, 'kakake'), path.join(dir, '..', 'kakake')]) {
      const hit = check(candidate);
      if (hit) return hit;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return '';
};

const KAKAKE = findKakake();
const esbuild = KAKAKE
  ? require(path.join(KAKAKE, 'node_modules', 'esbuild'))
  : require('esbuild');
console.log(KAKAKE ? 'kakake: ' + KAKAKE : 'kakake: 未找到宿主，使用仓库内 devDependencies 的 esbuild（CI 模式）');

// ---- 1. 构建 kakake 内置解析脚本（仅找到宿主时重建）----
const parseOut = path.join(root, 'src/gq_core/kakake-parse.mjs');
if (KAKAKE) {
  esbuild.buildSync({
    entryPoints: [path.join(KAKAKE, 'src', 'tools', 'media', 'parse-media.ts')],
    bundle: true, format: 'esm', platform: 'node', target: 'node20',
    outfile: parseOut,
  });
} else if (!fs.existsSync(parseOut)) {
  throw new Error('未找到 kakake 宿主，且仓库内缺少已提交的 src/gq_core/kakake-parse.mjs，无法构建');
}

// ---- 2. 构建插件入口（含 CJS 依赖的 createRequire polyfill + wasm base64 内联）----
esbuild.buildSync({
  entryPoints: [path.join(root, 'src/gq_entry.ts')],
  bundle: true, format: 'esm', platform: 'node', target: 'node20', charset: 'utf8',
  banner: { js: 'import{createRequire as __cR}from"node:module";const require=__cR(import.meta.url);' },
  outfile: path.join(root, 'dist/index.mjs'),
});

// ---- 3. 复制配置与 WebUI 到 dist/（构建产物目录，pack.py 从这里打包）----
const dist = path.join(root, 'dist');
const files = ['index.mjs', 'plugin.json', 'package.json', '插件文档.md'];
const webuiDir = 'webui';
/** plugin.json 的 background 字段引用的卡片背景图目录，构建时原样带入 dist / zip */
const pictureDir = 'picture';
const copyDir = (src, dst) => {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
};
fs.mkdirSync(dist, { recursive: true });
for (const f of files.slice(1)) fs.copyFileSync(path.join(root, f), path.join(dist, f));
fs.rmSync(path.join(dist, webuiDir), { recursive: true, force: true });
copyDir(path.join(root, webuiDir), path.join(dist, webuiDir));
if (fs.existsSync(path.join(root, pictureDir))) {
  fs.rmSync(path.join(dist, pictureDir), { recursive: true, force: true });
  copyDir(path.join(root, pictureDir), path.join(dist, pictureDir));
}
console.log('dist: ' + dist);

// ---- 4. 本地有宿主：打 GF-plugin-钙妻.zip 并同步宿主 plugins / runtime 目录 ----
if (!KAKAKE) {
  console.log('无 kakake 宿主：跳过本地 zip 与宿主部署（发布包由 pack.py 生成 GF-plugin-钙妻-v<版本>.zip）');
} else {
  const AdmZip = require(path.join(KAKAKE, 'node_modules', 'adm-zip'));
  const target = path.join(KAKAKE, 'plugins', 'GF-plugin-钙妻');
  const zipPath = path.join(root, 'GF-plugin-钙妻.zip');

  // 宿主加载时会把插件复制到 plugins_two/{appId}/，运行实例读的是那份副本
  const runtimeBase = path.join(KAKAKE, 'plugins_two');
  let runtime = '';
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(KAKAKE, 'data', 'connections.json'), 'utf8'));
    const conn = (cfg?.connections || []).find((c) => c?.type === 'qq_official' && c?.enable);
    if (conn?.appId) runtime = path.join(runtimeBase, String(conn.appId), 'GF-plugin-钙妻');
  } catch { /* 读不到配置就只更新源目录 */ }

  // 打包整个 dist（含 picture/ 背景图等所有产物），保持顶层目录 GF-plugin-钙妻/
  const addDistToZip = (absDir, zipDir) => {
    for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
      const abs = path.join(absDir, ent.name);
      if (ent.isDirectory()) addDistToZip(abs, zipDir + '/' + ent.name);
      else zip.addLocalFile(abs, zipDir);
    }
  };
  const zip = new AdmZip();
  addDistToZip(dist, 'GF-plugin-钙妻');
  zip.writeZip(zipPath);

  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  for (const f of files) fs.copyFileSync(path.join(dist, f), path.join(target, f));
  copyDir(path.join(dist, webuiDir), path.join(target, webuiDir));
  if (fs.existsSync(path.join(dist, pictureDir))) {
    copyDir(path.join(dist, pictureDir), path.join(target, pictureDir));
  }
  if (runtime) {
    fs.mkdirSync(runtime, { recursive: true });
    for (const f of files) fs.copyFileSync(path.join(dist, f), path.join(runtime, f));
    fs.rmSync(path.join(runtime, webuiDir), { recursive: true, force: true });
    copyDir(path.join(dist, webuiDir), path.join(runtime, webuiDir));
    if (fs.existsSync(path.join(dist, pictureDir))) {
      fs.rmSync(path.join(runtime, pictureDir), { recursive: true, force: true });
      copyDir(path.join(dist, pictureDir), path.join(runtime, pictureDir));
    }
  }
  console.log('zip: ' + zipPath);
  console.log('plugin: ' + target);
  if (runtime) console.log('runtime: ' + runtime);
}
