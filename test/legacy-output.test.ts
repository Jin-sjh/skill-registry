// registry-foundation C0：将被重新冻结的基线条目的旧输出特征测试。
// 在进程内按 capture.sh / capture-agents.sh 的顺序重放命令，把输出与 test/fixtures/legacy-baseline/ 的旧基线比较。
// 主目录的路径长度与基线采集时相同：util.inspect 打印数组时按宽度换行（I-001 的输出），长度不同会改变换行。
// 之后的检查点里，`list` 的旧输出改由 `list --effective` 得到，`init` 的旧输出改由 `import` 得到（见 LEGACY_COMMAND）。
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { format } from 'node:util';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { runCli } from '../src/cli/entry.js';
import { HARNESS_DEPRECATED } from '../src/sdk/index.js';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'legacy-baseline');
const BASE_HOME = 'C:\\Users\\018720\\AppData\\Local\\Temp\\skill-registry-baseline-home';
const BASE_AGENTS = 'C:\\Users\\018720\\AppData\\Local\\Temp\\skill-registry-baseline-agents';

// 旧命令 → 在当前代码上得到同样输出的命令。随检查点更新（C2：init → import；C4：list → list --effective）。
const LEGACY_COMMAND: Record<string, string[]> = {
  init: ['import'],
  'init --apply': ['import', '--apply'],
  list: ['list', '--effective'],
};
const legacy = (args: string[]): string[] => LEGACY_COMMAND[args.join(' ')] ?? args;

const parents: string[] = [];
afterAll(() => {
  for (const p of parents) rmSync(p, { recursive: true, force: true });
});

// 建一个与 target 等长的主目录；系统临时目录太长、无法对齐时返回 undefined。
function sameLengthHome(target: string): string | undefined {
  const parent = mkdtempSync(join(tmpdir(), 'sr-'));
  parents.push(parent);
  const pad = target.length - parent.length - 1;
  if (pad < 1) return undefined;
  const home = join(parent, 'h'.repeat(pad));
  mkdirSync(home, { recursive: true });
  return home;
}

function sandboxEnv(home: string, agent: string): Record<string, string> {
  return {
    USERPROFILE: home,
    HOME: home,
    APPDATA: join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(home, 'AppData', 'Local'),
    SKILLS_AGENT: agent,
    // scene-model 任务 7.8：打开自动迁移后，旧实现只在内部旧写入模式下可达（构造迁移前配置用）；
    // 本文件继续固定它的输出，新行为的基线见 capture-v2（任务 7.6）
    SKILLS_LEGACY_WRITES: '1',
  };
}

// 与 capture 脚本的 `{ cli 2>&1; echo exit=$?; }` 相同：标准输出与标准错误按顺序合并，末尾一行退出码。
function run(args: string[], home: string, cwd: string, env: Record<string, string>): string {
  const lines: string[] = [];
  const push = (...a: unknown[]): void => void lines.push(format(...a));
  const logSpy = vi.spyOn(console, 'log').mockImplementation(push);
  const errSpy = vi.spyOn(console, 'error').mockImplementation(push);
  try {
    const code = runCli(args, { home, cwd, env });
    lines.push(`exit=${code}`);
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
  }
  return lines.join('\n');
}

// util.inspect 会把路径里的反斜杠转义成两个，先还原再统一成正斜杠，再替换主目录。
function normalize(s: string, root: string): string {
  const slash = (x: string): string => x.split('\\\\').join('\\').split('\\').join('/');
  return slash(s.replace(/\r\n/g, '\n'))
    .split(slash(root))
    .join('<HOME>')
    .replace(/\.bak\.[0-9T:.-]+Z/g, '.bak.<ts>')
    .split('\n')
    .filter((l) => l !== HARNESS_DEPRECATED) // scene-model 任务 7.3：harness 命令多一行过期提示，其余输出不变
    .join('\n')
    .trimEnd();
}

const fixture = (name: string): string => readFileSync(join(FIXTURES, name), 'utf8');

function writeSkill(home: string, name: string, version: string, dir = join(home, '.skills-registry', name, version)): void {
  mkdirSync(dir, { recursive: true });
  const body = `---\nname: ${name}\nversion: ${version}\ndescription: fixture\n---\n\n# ${name}\n`;
  writeFileSync(join(dir, 'SKILL.md'), body, 'utf8');
}

describe('capture.sh 序列中将被重新冻结的条目', () => {
  const home = sameLengthHome(BASE_HOME);
  const outputs = new Map<number, string>();

  if (home) {
    const proj = join(home, 'proj');
    mkdirSync(join(proj, '.git'), { recursive: true });
    writeSkill(home, 'demo-alpha', '1.0.0');
    writeSkill(home, 'demo-alpha', '1.2.0');
    writeSkill(home, 'demo-beta', '0.1.0');
    const env = sandboxEnv(home, 'workbuddy');
    const steps: string[][] = [
      ['list'],
      ['store', 'prune'],
      ['add', 'demo-alpha', '--scene', 'work'],
      ['add', 'demo-beta', '--scene', 'work'],
      ['list'],
      ['sync', '--dry-run'],
      ['use', 'work'],
      ['why', 'demo-alpha'],
      ['doctor'],
      ['mcp', 'add', 'demo-search', '--type', 'stdio', '--command', 'npx', '--args', '-y,mcp-search'],
      ['mcp', 'list'],
      ['harness', 'add', 'dev', '--scene', 'work'],
      ['harness', 'add-mcp', 'dev', '--mcp', 'demo-search'],
      ['harness', 'use', 'dev', '--dry-run'],
      ['harness', 'use', 'dev'],
      ['harness', 'use', 'dev'],
      ['harness', 'restore', 'dev'],
      ['harness', 'list'],
      ['remove', 'demo-beta', '--scene', 'work'],
      ['harness', 'add', 'orphan', '--scene', 'no-such-scene'],
      ['harness', 'use', 'orphan'],
      ['harness', 'restore', 'orphan'],
      ['@rm-projections'],
      ['harness', 'use', 'dev'],
      ['harness', 'restore', 'dev'],
      ['add', 'demo-alpha', '--project', '--scene', 'work'],
      ['list'],
      ['remove', 'demo-alpha', '--project', '--scene', 'work'],
      ['mcp', 'remove', 'demo-search'],
      ['list'],
      [],
    ];
    let n = 0;
    for (const step of steps) {
      if (step[0] === '@rm-projections') {
        rmSync(join(home, '.workbuddy', '.mcp.json'), { force: true });
        rmSync(join(home, '.workbuddy', 'models.json'), { force: true });
        continue;
      }
      n += 1;
      outputs.set(n, run(legacy(step), home, proj, env));
    }
  }

  // scene-model C0（任务 1.3）补入的条目，注释写明由哪一组改变：
  // C3：空订阅不再表示全部（01、02、05、26、29）、add/use 不隐式建场景（03、04、07）；
  // C4：mcp remove 引用保护（28）；C6：harness 改为过期别名（12–16、18、20、21）。
  const cases: Array<[number, string]> = [
    [1, '01-list-empty.txt'],
    [2, '02-store-prune-preview.txt'],
    [3, '03-add-alpha-work.txt'],
    [4, '04-add-beta-work.txt'],
    [5, '05-list.txt'],
    [7, '07-use-work.txt'],
    [12, '12-harness-add.txt'],
    [13, '13-harness-add-mcp.txt'],
    [14, '14-harness-use-dry.txt'],
    [15, '15-harness-use.txt'],
    [16, '16-harness-use-again.txt'],
    [18, '18-harness-list.txt'],
    [20, '20-harness-use-missing-scene-add.txt'],
    [21, '21-harness-use-missing-scene.txt'],
    [26, '26-list-project.txt'],
    [28, '28-mcp-remove.txt'],
    [29, '29-list-final.txt'],
  ];
  it.skipIf(!home).each(cases)('第 %i 条与旧基线 %s 一致', (n, file) => {
    expect(normalize(outputs.get(n) ?? '', home!)).toBe(normalize(fixture(file), BASE_HOME));
  });

  // 无参帮助随 C2 起加入新命令（install 等）；旧基线的每一行仍须按原顺序出现，HELP_CHANGED 里的行除外。
  const HELP_CHANGED: string[] = [
    '  init [--project]       预览/吸入技能到全局 registry',
    '  store prune [--dry-run] 预览当前配置未引用版本',
    '  list                   显示 global/project/effective 三组',
    '  why <name>             解释技能来源与依赖',
    '  doctor                 扫描未声明的 depends_on',
    // scene-model 任务 7.6：场景模型改写的几行（新帮助由 out-v2 基线固定）
    '技能注册表 CLI (pnpm 范式 · 全局/项目/场景三维管理 + harness 环境预设)',
    '  use <scene>            统一切换 active_scene 并 sync',
    '  add <name> [--project] [--scene <scene>]',
    '  remove <name> [--project] [--scene <scene>]',
    '  harness ...            环境预设切换（harness list 查看子命令）',
    '  mcp ...                MCP 定义库管理（mcp list 查看子命令）',
  ];
  it.skipIf(!home)('第 30 条：旧帮助的每一行仍按原顺序出现', () => {
    const now = normalize(outputs.get(30) ?? '', home!).split('\n');
    const old = normalize(fixture('30-help-noargs.txt'), BASE_HOME).split('\n').filter((l) => !HELP_CHANGED.includes(l));
    let at = -1;
    for (const line of old) {
      const i = now.indexOf(line, at + 1);
      expect(i, `帮助里缺少或错位: ${line}`).toBeGreaterThan(at);
      at = i;
    }
    expect(now.length).toBeGreaterThan(old.length);
  });

  // I-003 修复（任务 2.7）后第 24 条不再用过时备份覆盖当前文件，旧输出不再成立；这里固定新的输出。
  it.skipIf(!home)('第 24 条：目标文件被删除后再投影，restore 报告没有备份', () => {
    expect(normalize(outputs.get(24) ?? '', home!)).toBe(
      [
        'harness dev 的投影无备份记录（投影时目标文件原本不存在，未产生备份）。',
        '如需清理，请手动处理: <HOME>/.workbuddy/.mcp.json',
        'exit=0',
      ].join('\n'),
    );
  });
});

describe('capture-agents.sh 序列中将被重新冻结的条目', () => {
  const agents: Array<[string, string]> = [
    ['claude-code', '.claude/skills'],
    ['codex', '.codex/skills'],
    ['codebuddy', '.codebuddy/skills'],
  ];
  for (const [agent, viewRel] of agents) {
    const baseHome = `${BASE_AGENTS}\\${agent}`;
    const home = sameLengthHome(baseHome);
    const outputs = new Map<number, string>();
    if (home) {
      const proj = join(home, 'proj');
      mkdirSync(join(proj, '.git'), { recursive: true });
      writeSkill(home, 'demo-alpha', '1.0.0');
      writeSkill(home, 'demo-beta', '1.0.0');
      writeSkill(home, 'legacy-one', '1.0.0', join(home, ...viewRel.split('/'), 'legacy-one'));
      const env = sandboxEnv(home, agent);
      const steps = [
        ['init'],
        ['init', '--apply'],
        ['add', 'demo-alpha', '--scene', 'work'],
        ['sync'],
        ['list'],
        ['harness', 'add', 'dev', '--scene', 'work'],
        ['harness', 'use', 'dev', '--dry-run'],
      ];
      steps.forEach((step, i) => outputs.set(i + 1, run(legacy(step), home, proj, env)));
    }
    // scene-model C0（任务 1.3）补入：02（import 把技能加入 general，C6）、03（add 不隐式建场景，C3）、06、07（harness 别名，C6）。
    const cases: Array<[number, string]> = [
      [1, `${agent}-01-init-preview.txt`],
      [2, `${agent}-02-init-apply.txt`],
      [3, `${agent}-03-add.txt`],
      [5, `${agent}-05-list.txt`],
      [6, `${agent}-06-harness-add.txt`],
      [7, `${agent}-07-harness-use-dry.txt`],
    ];
    it.skipIf(!home).each(cases)(`${agent} 第 %i 条与旧基线 %s 一致`, (n, file) => {
      expect(normalize(outputs.get(n) ?? '', home!)).toBe(normalize(fixture(join('agents', file)), baseHome));
    });
  }
});
