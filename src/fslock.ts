// 跨进程的文件写锁（ADR-0009 的规则）：以 O_EXCL 创建锁文件，拿不到时每 25ms 重试，
// 超过 waitMs 抛出调用方给的错误；锁文件超过 staleMs 没有变动视为残留，接管。
// 锁文件内容为持有者的“主机名 进程号”（scene-model 任务 3.3）：同一主机上持有进程已不存在（崩溃、被杀）时立即接管，
// 不必等 staleMs；内容为空或无法判断时只按 staleMs。
// 同一进程内对同一锁的嵌套获取不重复加锁（迁移持锁期间还要读写共享场景文件）。
import { closeSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { hostname } from 'node:os';

export interface FileLockOptions {
  waitMs?: number; // 缺省 5 秒
  staleMs?: number; // 缺省 10 分钟
}

const held = new Map<string, number>();

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

const owner = (): string => `${hostname()} ${process.pid}`;

// 锁的持有者在本机且进程已不存在。
function ownerGone(lockPath: string): boolean {
  let text: string;
  try {
    text = readFileSync(lockPath, 'utf8').trim();
  } catch {
    return false;
  }
  const m = /^(.+) (\d+)$/.exec(text);
  if (!m || m[1] !== hostname()) return false;
  const pid = Number(m[2]);
  if (pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

function acquire(lockPath: string, waitMs: number, staleMs: number, onTimeout: () => Error): void {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const fd = openSync(lockPath, 'wx');
      try {
        writeSync(fd, owner());
      } finally {
        closeSync(fd);
      }
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      // Windows 上锁文件正被另一进程删除时，创建会短暂报 EPERM，按“被占用”处理
      if (code !== 'EEXIST' && code !== 'EPERM') throw e;
    }
    try {
      if (Date.now() - statSync(lockPath).mtimeMs > staleMs || ownerGone(lockPath)) {
        rmSync(lockPath, { force: true }); // 残留锁：接管
        continue;
      }
    } catch {
      continue; // 锁刚被释放，立即重试
    }
    if (Date.now() >= deadline) throw onTimeout();
    sleepSync(25);
  }
}

// 持锁执行 fn；fn 抛错时照常释放锁。
export function withFileLock<T>(lockPath: string, fn: () => T, onTimeout: () => Error, opts: FileLockOptions = {}): T {
  const depth = held.get(lockPath) ?? 0;
  if (depth === 0) acquire(lockPath, opts.waitMs ?? 5000, opts.staleMs ?? 10 * 60 * 1000, onTimeout);
  held.set(lockPath, depth + 1);
  try {
    return fn();
  } finally {
    if (depth === 0) {
      held.delete(lockPath);
      // 等待者会短暂打开锁文件读取持有者；Windows 上此时删除可能报 EPERM/EBUSY，重试几次
      rmSync(lockPath, { force: true, maxRetries: 20, retryDelay: 10 });
    } else held.set(lockPath, depth);
  }
}
