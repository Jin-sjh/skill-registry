import { app, BrowserWindow, ipcMain } from 'electron';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { resolveDefaultAgent, setChoiceFile, setStartupResolution } from '../agents/resolve.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// 启动时在运行期确定 Agent：显式（--agent / SKILLS_AGENT，应用自己写下的标记除外）> 记住的选择 >
// 第一个检测到 > workbuddy。结果交给 api.ts，api.ts 首次调用时据此构造 SDK client。
// C6 起没有模块在加载时读取 Agent，所以不再写 SKILLS_AGENT / SKILLS_AGENT_BY_APP 环境变量；
// 旧版本留下的标记仍按原规则识别（explicitAgent）。“选择后重启”的产品行为不变。
const choiceFile = join(app.getPath('userData'), 'agent-choice.json');
setChoiceFile(choiceFile);
setStartupResolution(resolveDefaultAgent({ argv: process.argv, env: process.env, choiceFile }));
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
