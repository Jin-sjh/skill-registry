// 测试共用：本地 HTTP 服务，代替 GitHub 与 ZIP URL（registry-foundation D3）。只监听 127.0.0.1 的随机端口。
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export type Route =
  | { kind: 'body'; body: Buffer | string; status?: number; contentType?: string }
  | { kind: 'status'; status: number } // 例如 404
  | { kind: 'hang' } // 收到请求后不回应，用于超时
  | { kind: 'stream'; bytes: number; chunk?: number }; // 不带长度、分块发送 bytes 个 0，用于超大响应体

export interface TestServer {
  url: string; // 不带结尾斜杠
  requests: string[]; // 按顺序记录收到的路径
  close(): Promise<void>;
}

export async function startServer(routes: Record<string, Route>): Promise<TestServer> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    const path = req.url ?? '/';
    requests.push(path);
    const route = routes[path];
    if (!route) {
      res.writeHead(404).end();
      return;
    }
    switch (route.kind) {
      case 'body':
        res.writeHead(route.status ?? 200, { 'content-type': route.contentType ?? 'application/zip' });
        res.end(route.body);
        return;
      case 'status':
        res.writeHead(route.status).end();
        return;
      case 'hang':
        return; // 连接在 close() 时被强制断开
      case 'stream': {
        res.writeHead(200, { 'content-type': 'application/zip' });
        const size = route.chunk ?? 1 << 20;
        let left = route.bytes;
        const pump = (): void => {
          while (left > 0) {
            const n = Math.min(size, left);
            left -= n;
            if (!res.write(Buffer.alloc(n))) {
              res.once('drain', pump);
              return;
            }
          }
          res.end();
        };
        res.on('close', () => (left = 0));
        pump();
        return;
      }
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
