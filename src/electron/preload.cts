import { contextBridge, ipcRenderer } from 'electron';

// 仅向渲染进程暴露受控的 api.call，避免直接暴露 node 能力。
contextBridge.exposeInMainWorld('api', {
  call: (method: string, params: Record<string, unknown> = {}): Promise<any> =>
    ipcRenderer.invoke('api', method, params),
  pickDirectory: (): Promise<any> => ipcRenderer.invoke('pickDirectory'),
  onStateChanged: (cb: () => void): void => {
    ipcRenderer.on('state-changed', () => cb());
  },
});
