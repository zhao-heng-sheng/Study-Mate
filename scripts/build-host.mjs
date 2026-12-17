import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

// Host 侧（DSH 插件入口 + lib/ 数据层）预编译为同目录 ESM .js。
//
// 为什么需要这一步：DSH Go 的 iOS 运行时是 --jitless 且移除了 WebAssembly，Node 的
// 原生 TypeScript 类型擦除依赖 WASM（amaro），因此 .ts 无法直接加载（issue #1546 /
// #3049）。把 Host 源码编译成普通 .js 后，运行时不再需要 TypeScript 解析器。
//
// 约束：
// - 保留 src 原件（桌面测试与 Antigravity sidecar 仍直接读取 .ts）；
// - 生成的 .js 与 .ts 同目录同名，保证相对 import.meta.url 资源路径不变；
// - 所有相对 import/export 说明符的 .ts 扩展名改写成 .js，再交给 esbuild 擦除类型；
// - 只处理 Host 运行必需的 bin/dsh-plugin.ts 与 lib/**/*.ts，bin/*.mjs 入口手工维护。

const root = fileURLToPath(new URL('../', import.meta.url));
const entries = [];

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && entry.name.endsWith('.ts')) entries.push(full);
  }
}

walk(path.join(root, 'lib'));
const plugin = path.join(root, 'bin', 'dsh-plugin.ts');
if (!fs.existsSync(plugin)) throw new Error('缺少 Host 插件入口：bin/dsh-plugin.ts');
entries.unshift(plugin);

function rewriteSpecifiers(source) {
  let rewrites = 0;
  const replace = (match, lead, quote, spec, tail = '') => {
    if (!spec.endsWith('.ts')) return match;
    rewrites += 1;
    return `${lead}${quote}${spec.slice(0, -3)}.js${quote}${tail}`;
  };
  let code = source
    .replace(/(\bfrom\s*)(['"])([^'"]+)\2/g, (match, lead, quote, spec) => replace(match, lead, quote, spec))
    .replace(/(\bimport\s+)(['"])([^'"]+)\2/g, (match, lead, quote, spec) => replace(match, lead, quote, spec))
    .replace(/(\bimport\s*\(\s*)(['"])([^'"]+)\2(\s*\))/g, (match, lead, quote, spec, tail) => replace(match, lead, quote, spec, tail));
  return { code, rewrites };
}

let totalRewrites = 0;
for (const file of entries) {
  const source = fs.readFileSync(file, 'utf8');
  const rewritten = rewriteSpecifiers(source);
  totalRewrites += rewritten.rewrites;
  const result = await esbuild.transform(rewritten.code, {
    loader: 'ts',
    format: 'esm',
    target: 'node24',
    platform: 'node',
    sourcefile: path.relative(root, file).split(path.sep).join('/'),
    legalComments: 'inline',
    charset: 'utf8',
    logLevel: 'warning',
  });
  const output = file.slice(0, -3) + '.js';
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, result.code);
}

console.log(`StudyMate Host JS: ${entries.length} modules compiled, ${totalRewrites} specifiers rewritten.`);
