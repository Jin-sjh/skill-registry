// 在临时用户目录中启动桌面应用，用于安全走查：不会读取或修改真实的 ~/.config/skills、~/.skills-registry、~/.claude 等。
// 用法（在仓库根目录，先 npm run build）：node .viberigor/changes/archive/2026-12-11-extract-shared-service/evidence/launch-sandbox.mjs
// 关闭应用窗口后，临时目录会被删除。
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const repo = resolve(import.meta.dirname, '../../../..');
const require = createRequire(join(repo, 'package.json'));
const electronPath = require('electron');

const sandbox = mkdtempSync(join(tmpdir(), 'skills-sandbox-'));
const proj = join(sandbox, 'proj');
mkdirSync(join(proj, '.git'), { recursive: true });
writeFileSync(join(proj, '.skills.toml'), '');

function writeSkill(name, version) {
  const dir = join(sandbox, '.skills-registry', name, version);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\nversion: ${version}\ndescription: sandbox fixture ${name}\n---\n\n# ${name}\n`);
}
writeSkill('demo-alpha', '1.0.0');
writeSkill('demo-alpha', '1.2.0');
writeSkill('demo-beta', '0.1.0');

console.log('临时用户目录:', sandbox);
console.log('项目目录（请粘贴到窗口左上角“项目目录”输入框，做项目级走查）:', proj);
console.log('已准备技能: demo-alpha@1.0.0、demo-alpha@1.2.0、demo-beta@0.1.0。关闭窗口后临时目录会被删除。');

// 只改 USERPROFILE 会让 Electron 在 Windows 上启动即崩溃（退出码 0x80000003），需要把 APPDATA 一并指到临时目录。
const appData = join(sandbox, 'AppData', 'Roaming');
const localAppData = join(sandbox, 'AppData', 'Local');
mkdirSync(appData, { recursive: true });
mkdirSync(localAppData, { recursive: true });

const child = spawn(electronPath, ['.'], {
  cwd: repo,
  stdio: 'inherit',
  env: { ...process.env, USERPROFILE: sandbox, HOME: sandbox, APPDATA: appData, LOCALAPPDATA: localAppData },
});
child.on('exit', () => {
  rmSync(sandbox, { recursive: true, force: true });
  console.log('已删除临时目录。');
});
