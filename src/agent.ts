// 解析全局 --agent 标志，写入环境变量，供 config.ts 在模块求值阶段读取。
//
// 之所以单独成模块并被 config.ts import：ESM 中依赖模块先于依赖方求值，
// 因此 agent.ts 一定先于 config.ts 执行，确保 config.ts 顶部的路径常量
// 在求值时已经读到正确的 agent 前缀，绕开 import 提升问题。

function parseAgentArgv(): string | undefined {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--agent') return argv[i + 1];
    if (a.startsWith('--agent=')) return a.slice('--agent='.length);
  }
  return undefined;
}

const fromArgv = parseAgentArgv();
const AGENT = fromArgv ?? process.env.SKILLS_AGENT ?? 'workbuddy';
// 让环境变量也反映 argv 的结果，便于任何从 env 读取的代码保持一致。
if (fromArgv) process.env.SKILLS_AGENT = AGENT;

export const AGENT_NAME = AGENT;
