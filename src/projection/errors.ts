// 投影无法安全进行（例如 Codex 配置里的写法无法安全改写）。projectFiles 把它转成该文件的错误，不写入。
export class ProjectionUnsafe extends Error {}
