// 在临时用户目录中启动桌面应用，用于 Agent 识别的走查：不读取也不修改真实的用户目录。
// 预置 .claude 与 .codex 目录，让界面能检测到这两个 Agent；其余 Agent 显示“未检测到目录”。
// 用法（仓库根目录，先 npm run build）：node .viberigor/changes/desktop-agent-detection/evidence/launch-sandbox.mjs [应用参数，如 --agent codex]
// 注意：切换 Agent 会让应用重启，原进程退出后新进程接着运行，所以本脚本不会自动删除临时目录，
// 走查结束、关闭窗口后请手动删除打印出的临时目录。
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const repo = resolve(import.meta.dirname, '../../../../..');
const electronPath = createRequire(join(repo, 'package.json'))('electron');

const sandbox = mkdtempSync(join(tmpdir(), 'skills-sandbox-'));
const proj = join(sandbox, 'proj');
mkdirSync(join(proj, '.git'), { recursive: true });
writeFileSync(join(proj, '.skills.toml'), '');
mkdirSync(join(sandbox, '.claude'), { recursive: true });
mkdirSync(join(sandbox, '.codex'), { recursive: true });

function writeSkill(name, version) {
  const dir = join(sandbox, '.skills-registry', name, version);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\nversion: ${version}\ndescription: sandbox fixture ${name}\n---\n\n# ${name}\n`);
}
writeSkill('demo-alpha', '1.0.0');
writeSkill('demo-alpha', '1.2.0');
writeSkill('demo-beta', '0.1.0');

const appData = join(sandbox, 'AppData', 'Roaming');
const localAppData = join(sandbox, 'AppData', 'Local');
mkdirSync(appData, { recursive: true });
mkdirSync(localAppData, { recursive: true });

console.log('SANDBOX=' + sandbox);
console.log('PROJECT=' + proj);
console.log('预置：.claude、.codex 目录；技能 demo-alpha@1.0.0、demo-alpha@1.2.0、demo-beta@0.1.0。');

const env = { ...process.env, USERPROFILE: sandbox, HOME: sandbox, APPDATA: appData, LOCALAPPDATA: localAppData };
delete env.SKILLS_AGENT;
delete env.SKILLS_AGENT_BY_APP;
spawn(electronPath, ['.', ...process.argv.slice(2)], { cwd: repo, stdio: 'ignore', env, detached: false });
