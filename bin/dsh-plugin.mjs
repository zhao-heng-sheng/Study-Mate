// npm / DSH 入口：直接导出预编译的 Host 插件契约（build:host 生成同目录 dsh-plugin.js）。
//
// `Config` 必须从**这个入口**转出去：宿主读的是 package.json exports["."] 指向的 `.mjs`，
// 不是 `dsh-plugin.ts`。schema 与插件本体同住 `dsh-plugin.ts`（schemastery 由宿主提供，
// 与 dsh-win-pwsh7 同一条）。运行期不使用 TypeScript 类型擦除：DSH Go 的 iOS 运行时
// 移除了 WebAssembly，Node 原生 TS 加载无法工作。
export { inject, apply, Config } from './dsh-plugin.js';
