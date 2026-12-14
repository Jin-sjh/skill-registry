// 新模型的写入（scene-model C3）：持 workbench.lock 读改写共享场景文件与各 Agent 的 schema 2 配置。
// 只写内容有变化的文件。
import { serializeAgentConfigV2 } from './agent-config.js';
import { writeAgentConfigV2 } from './load.js';
import { loadSceneModel } from './model.js';
import type { ModelEnv, SceneModelState } from './model.js';
import { withWorkbenchLock, writeWorkbench } from './store.js';
import { serializeWorkbench, workbenchPath } from './workbench.js';

export function mutateSceneModel<R>(e: ModelEnv, fn: (m: SceneModelState) => R): R {
  const path = workbenchPath(e.home);
  return withWorkbenchLock(path, () => {
    const m = loadSceneModel(e);
    const wbBefore = serializeWorkbench(m.workbench);
    const before = new Map(Object.values(m.agents).map((a) => [a.agent, serializeAgentConfigV2(a.config)]));
    const r = fn(m);
    if (serializeWorkbench(m.workbench) !== wbBefore) writeWorkbench(path, m.workbench);
    for (const a of Object.values(m.agents)) {
      if (serializeAgentConfigV2(a.config) !== before.get(a.agent)) writeAgentConfigV2(a.path, a.config);
    }
    return r;
  });
}
