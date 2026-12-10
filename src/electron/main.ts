import { app, BrowserWindow, ipcMain } from 'electron';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { allProfiles, builtinAgentNames } from '../profiles.js';
import { resolveStartupAgent } from '../agents/resolve.js';
import { setChoiceFile, setStartupResolution } from '../service/agents.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// 必须在加载 api.js（进而加载 agent.ts / config.ts）之前确定 Agent：
// agent.ts 在模块求值时就固定 Agent，之后无法热切换，所以这里先决定再动态加载。
// 顺序：选择文件路径 -> 启动取值 -> 非显式时写环境变量与标记 -> 加载 api.js。
const choiceFile = join(app.getPath('userData'), 'agent-choice.json');
setChoiceFile(choiceFile);
const startup = resolveStartupAgent({
  argv: process.argv,
  env: process.env,
  choiceFile,
  profiles: allProfiles(),
  builtinOrder: builtinAgentNames(),
});
setStartupResolution(startup);
if (startup.source !== 'explicit') {
  process.env.SKILLS_AGENT = startup.name;
  // 标记这是应用自己写下的：app.relaunch() 后新进程可能继承该变量，不能把它当成用户显式指定。
  process.env.SKILLS_AGENT_BY_APP = startup.name;
}
const { dispatch } = await import('./api.js');

// setAgent 成功后由应用重启，让新 Agent 生效；重启期间关窗不退出。
let restarting = false;

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 880,
    minHeight: 600,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(join(__dirname, '../../public/ui.html'));
  win.setMenuBarVisibility(false);
}

app.whenReady().then(() => {
  ipcMain.handle('api', (_e: unknown, method: string, params: Record<string, unknown>) => {
    // 已经在重启：不再接受新的切换，避免返回值与最终结果不一致。
    if (method === 'setAgent' && restarting) return { ok: false, error: '正在重启应用，请稍候。' };
    const result = dispatch(method, params as Record<string, any>);
    if (method === 'setAgent' && result.ok && (result as any).data?.restart && !restarting) {
      restarting = true;
      // 先让 IPC 结果回到界面，再重启。
      setTimeout(() => {
        app.relaunch();
        app.exit(0);
      }, 100);
    }
    return result;
  });
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !restarting) app.quit();
});
