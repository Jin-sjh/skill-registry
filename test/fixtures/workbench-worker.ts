// scenes-store.test.ts 的并发子进程：持锁读改写共享场景文件，逐个加 count 个场景。
import { emptyScene, updateWorkbench } from '../../src/scenes/store.js';

const [path, prefix, count] = process.argv.slice(2);
for (let i = 0; i < Number(count); i++) {
  updateWorkbench(path, (wb) => {
    wb.scenes[`${prefix}-${i}`] = emptyScene();
  });
}
