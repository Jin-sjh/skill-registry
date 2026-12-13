// 共享场景文件的写入与写锁（scene-model design D1）。读取与解析在 workbench.ts（只读，供只读命令使用）。
// 写入：临时文件加改名。读改写必须持 workbench.lock（O_EXCL，规则同来源索引）；同一进程内嵌套持锁不重复加锁。
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { withFileLock } from '../fslock.js';
import type { FileLockOptions } from '../fslock.js';
import { SdkError } from '../sdk/errors.js';
import { WORKBENCH_LOCK, emptyWorkbench, readWorkbench, serializeWorkbench } from './workbench.js';
import type { Workbench } from './workbench.js';

export * from './workbench.js';

// 写入（临时文件加改名）。调用方负责持锁。
export function writeWorkbench(path: string, wb: Workbench): void {
  mkdirSync(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp.${process.pid}`;
  writeFileSync(tempPath, serializeWorkbench(wb));
  renameSync(tempPath, path);
}

export function withWorkbenchLock<T>(path: string, fn: () => T, opts: FileLockOptions = {}): T {
  mkdirSync(dirname(path), { recursive: true });
  const lockPath = join(dirname(path), WORKBENCH_LOCK);
  const timeout = (): Error =>
    new SdkError('WORKBENCH_LOCKED', `共享场景文件正被另一个进程写入（${lockPath}），等待超时，未写入。请稍后重试。`, { path: lockPath });
  return withFileLock(lockPath, fn, timeout, opts);
}

// 持锁读改写：文件不存在时从空的共享模型开始。mutate 抛错时不写入。
export function updateWorkbench(path: string, mutate: (wb: Workbench) => Workbench | void, opts: FileLockOptions = {}): Workbench {
  return withWorkbenchLock(
    path,
    () => {
      const current = readWorkbench(path) ?? emptyWorkbench();
      const next = mutate(current) ?? current;
      writeWorkbench(path, next);
      return next;
    },
    opts,
  );
}
