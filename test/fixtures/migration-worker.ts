// scenes-migrate-apply.test.ts 的子进程。
//   abort <home>：执行迁移，在提交（pending 改名）之前退出进程，模拟崩溃。
//   hold <home> <ms> <ready>：持 workbench.lock 若干毫秒；拿到锁后写 ready 文件。
import { writeFileSync } from 'node:fs';
import { applyMigration } from '../../src/scenes/migrate-apply.js';
import { collectMigrationInput, prepareMigration } from '../../src/scenes/migrate.js';
import { withWorkbenchLock, workbenchPath } from '../../src/scenes/store.js';
import { join } from 'node:path';

const [mode, home, ms, ready] = process.argv.slice(2);
// 与 scene-legacy/build.ts 的 sandboxEnv 相同（那个文件引用 vitest，子进程里不能加载）。
const sandboxEnv = (h: string) => ({
  USERPROFILE: h,
  HOME: h,
  APPDATA: join(h, 'AppData', 'Roaming'),
  LOCALAPPDATA: join(h, 'AppData', 'Local'),
  CODEX_HOME: undefined,
  CLAUDE_CONFIG_DIR: undefined,
  CODEBUDDY_CONFIG_DIR: undefined,
});
if (mode === 'abort') {
  const input = collectMigrationInput({ home, env: sandboxEnv(home), platform: process.platform });
  const plan = prepareMigration(input);
  if ('blocked' in plan) process.exit(2);
  applyMigration({ home, input, plan, beforeCommit: () => process.exit(3) });
  process.exit(0);
} else if (mode === 'hold') {
  withWorkbenchLock(workbenchPath(home), () => {
    writeFileSync(ready, 'ok');
    const until = Date.now() + Number(ms);
    while (Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  });
}
