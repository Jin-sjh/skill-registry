// SDK 的错误类型（design D2）：预期的业务失败用结果里的 status 表示，不抛出；
// I/O 与程序错误抛 SdkError，带稳定的错误码。message 与改造前抛出的文字保持一致，
// 所以桌面端把 e.message 返回给界面时内容不变。
// 本文件是叶子模块：不 import 任何项目内文件，低层模块可以直接引用。

export type SdkErrorCode =
  | 'CONFIG_PARSE' // 全局 config.toml 无法解析
  | 'PROJECT_CONFIG_PARSE' // 项目 .skills.toml 无法解析
  | 'LOCK_CORRUPT' // harness.lock 无法读取或解析
  | 'REGISTRY_INDEX_CORRUPT' // 注册表的来源索引无法解析（registry-foundation）
  | 'REGISTRY_INDEX_LOCKED' // 来源索引的写锁被占用，等待超时
  | 'WORKBENCH_PARSE' // 共享场景文件 workbench.toml 无法解析或结构不对（scene-model）
  | 'WORKBENCH_LOCKED' // 共享场景文件的写锁被占用，等待超时
  | 'MIGRATION_BLOCKED' // 迁移无法进行（配置无法解析、场景名不合法、核对不一致），未写任何文件
  | 'MIGRATION_FAILED' // 迁移写入中途失败，已按日志复原
  | 'PATH_UNSAFE' // 目标路径不安全（C5 的链接与复制使用）
  | 'INTERNAL'; // 其他未归类的异常

export class SdkError extends Error {
  readonly code: SdkErrorCode;
  readonly path?: string;

  constructor(code: SdkErrorCode, message: string, opts: { path?: string; cause?: unknown } = {}) {
    super(message, opts.cause === undefined ? undefined : { cause: opts.cause });
    this.name = 'SdkError';
    this.code = code;
    this.path = opts.path;
  }
}

export function isSdkError(e: unknown): e is SdkError {
  return e instanceof SdkError;
}

// 把任意异常归一为 SdkError（--json 路径输出 { ok:false, error:{ code, message } } 时使用）。
export function toSdkError(e: unknown): SdkError {
  if (e instanceof SdkError) return e;
  return new SdkError('INTERNAL', e instanceof Error ? e.message : String(e), { cause: e });
}
