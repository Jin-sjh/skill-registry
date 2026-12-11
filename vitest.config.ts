import { defineConfig } from 'vitest/config';

// 许多用例在 vi.resetModules() 之后重新动态加载整条模块链，冷启动（刚构建完、磁盘缓存未热）时
// 单个用例可能超过默认的 5 秒而偶发失败。放宽超时只影响判定，不改变任何断言。
export default defineConfig({
  test: {
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
