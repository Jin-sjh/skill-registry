// 命令行输出的唯一出口。保持 console.log / console.error 的多参数形式：
// 两参数的“标签 + 路径”不会把路径里的 % 当作格式符。不要写 forEach(log)：会把下标与数组一并输出（I-001）。

export function log(...args: unknown[]): void {
  console.log(...args);
}

export function err(...args: unknown[]): void {
  console.error(...args);
}
