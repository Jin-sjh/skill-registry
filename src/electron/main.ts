import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { resolveDefaultAgent, setChoiceFile, setStartupResolution } from '../agents/resolve.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// 启动时在运行期确定 Agent：显式（--agent / SKILLS_AGENT，应用自己写下的标记除外）> 记住的选择 >
// 第一个检测到 > workbuddy。结果交给 api.ts，api.ts 首次调用时据此构造 SDK client。
// C6 起没有模块在加载时读取 Agent，所以不再写 SKILLS_AGENT / SKILLS_AGENT_BY_APP 环境变量；
// 旧版本留下的标记仍按原规则识别（explicitAgent）。界面不再提供“选择 Agent 并重启”，场景切换作用于全部已检测的 Agent。
const choiceFile = join(app.getPath('userData'), 'agent-choice.json');
setChoiceFile(choiceFile);
setStartupResolution(resolveDefaultAgent({ argv: process.argv, env: process.env, choiceFile }));
const { dispatch, setStateChangedListener } = await import('./api.js');
// 后台检查发现外部改动并刷新缓存时，通知所有窗口重新渲染当前页面
setStateChangedListener(() => {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('state-changed');
});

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
  ipcMain.handle('api', (_e: unknown, method: string, params: Record<string, unknown>) => dispatch(method, params as Record<string, any>));
  // 目录选择只返回路径，业务校验仍在 SDK（desktop-ui-v2 design 风险一节）
  ipcMain.handle('pickDirectory', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    return r.canceled || !r.filePaths[0] ? { ok: false, error: '已取消。' } : { ok: true, data: { path: r.filePaths[0] } };
  });
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
