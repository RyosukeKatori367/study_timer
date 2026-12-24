import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages では https://<ユーザー名>.github.io/study_timer/ で公開されるので、
// リポジトリ名を base に指定する。
const base = '/study_timer/';

export default defineConfig({
  base,
  build: {
    // Firebase（グループ機能）は、使う人だけが後から読み込む別のファイルになる。大きいのはそのため
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      input: {
        main: 'index.html',
        // セキュリティルールの確かめ用（アプリからはリンクしない）
        cloudTest: 'cloud-test.html',
        // アニメーションの確かめ用（アプリからはリンクしない）
        lab: 'lab.html',
      },
    },
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      // 模様の画像もオフラインで使えるように、最初にまとめて保存しておく
      includeAssets: ['apple-touch-icon.png', 'favicon.png', 'patterns/*.svg', 'sfx/*.mp3', 'rank-guide/*.webp', 'rank-bg/*.webp'],
      // 大きいもの（動画・曲）は最初には保存しない。一度見たものだけ保存して、オフラインでも出す
      workbox: {
        // 新デザイン（src/neo）は選んだ人だけが使うので、最初には保存しない。一度開いたら保存して、オフラインでも開けるようにする
        globIgnores: ['**/neo-*'],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/neo-[^/]+\.(js|css)$/,
            handler: 'CacheFirst',
            options: { cacheName: 'neo', expiration: { maxEntries: 6 }, cacheableResponse: { statuses: [200] } },
          },
          // ロビーの音楽の一覧（オフラインでは前に読んだもの）
          {
            urlPattern: /\/music\/music\.json/,
            handler: 'NetworkFirst',
            options: { cacheName: 'lobby-music-list', networkTimeoutSeconds: 4 },
          },
          // ロビーの音楽（2026-12-02）。一度流れた曲だけ保存
          {
            urlPattern: /\/music\/.*\.(mp3|m4a|aac|ogg|wav)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'lobby-music',
              expiration: { maxEntries: 30 },
              cacheableResponse: { statuses: [200] },
            },
          },
          // ガチャの動画（2026-12-01、ユーザーが「一度流れたものだけ保存」を選んだ）。丸ごと読んだもの（200）だけ保存
          {
            urlPattern: /\/gacha\/star\d\.mp4/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'gacha-videos',
              expiration: { maxEntries: 8 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
      manifest: {
        name: 'グミ勉',
        short_name: 'グミ勉',
        description: '勉強用タイマー',
        lang: 'ja',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#000000',
        theme_color: '#000000',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
