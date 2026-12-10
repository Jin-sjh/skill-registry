#!/usr/bin/env node
// 命令行可执行入口。逻辑在 cli/entry.ts：参数解析、确定 Agent、调用 SDK client、渲染或输出 JSON。
import { runCli } from './cli/entry.js';

process.exitCode = runCli(process.argv.slice(2));
