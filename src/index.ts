#!/usr/bin/env node
// 命令行可执行入口。逻辑在 cli/entry.ts：参数解析、确定 Agent、调用 SDK client、渲染或输出 JSON。
import { run } from './cli/entry.js';

// 同步命令直接得到退出码；需要下载的命令返回 Promise。
const result = run(process.argv.slice(2));
if (typeof result === 'number') process.exitCode = result;
else void result.then((code) => (process.exitCode = code));
