# グミ勉（study_timer）の決まりごと

## タグを足すとき（2026-12-08〜、毎回）

- `src/tags.ts`（定義）・`src/styles.ts`（交換所の表とレア度。ガチャは 2026-12-25 に廃止）・`src/style.css`（見た目）に足す
- ストアを開いたときのアナウンス：`src/pages/newtags-intro.ts` の `BATCHES` の頭に、新しい id とタグを足す（前のアナウンスを見た人には、新しく足した分だけ出る）。`UNTIL` が過ぎていたら延ばす
- `src/news.ts` にお知らせを1件足す
- `src/styles.test.ts` の数（全部の種類・レア度ごとの数）を直す
