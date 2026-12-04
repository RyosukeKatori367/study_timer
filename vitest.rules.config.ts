// ルールのテスト（rules-test/）だけを動かす設定。npm run test:rules から使う。
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['rules-test/**/*.ts'],
    testTimeout: 20000,
    hookTimeout: 30000,
    fileParallelism: false,
  },
});
