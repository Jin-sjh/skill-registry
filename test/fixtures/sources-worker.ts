// registry-sources.test.ts 的并发子进程：向来源索引逐条追加 count 条记录。
import { updateSources } from '../../src/registry/sources.js';

const [registryDir, prefix, count] = process.argv.slice(2);
for (let i = 0; i < Number(count); i++) {
  updateSources(registryDir, (cur) => [
    ...cur,
    {
      name: `${prefix}-${i}`,
      version: '1.0.0',
      kind: 'local',
      location: '/src',
      subpath: '',
      hash: `tree:sha256:${'0'.repeat(64)}`,
      installedAt: new Date().toISOString(),
    },
  ]);
}
