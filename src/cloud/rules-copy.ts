// ルールの更新ページ（cloud-test.html）の「ルールをコピー」。firestore.rules をそのまま組み込んで、1回押せばコピーできる。

import rules from '../../firestore.rules?raw';

const btn = document.getElementById('copy') as HTMLButtonElement;
const info = document.getElementById('rules-info')!;
const area = document.getElementById('rules-text') as HTMLTextAreaElement;

const lines = rules.split('\n').length;
// 貼ったものが今のものか見分けるための短いしるし
let h = 0;
for (let i = 0; i < rules.length; i++) h = (h * 31 + rules.charCodeAt(i)) | 0;
const mark = (h >>> 0).toString(16).padStart(8, '0').slice(0, 6);
info.textContent = `${lines}行・しるし ${mark}`;
area.value = rules;

btn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(rules);
    btn.textContent = 'コピーしました';
    btn.classList.add('done');
    setTimeout(() => {
      btn.textContent = 'ルールをコピー';
      btn.classList.remove('done');
    }, 2500);
  } catch {
    // コピーできないときは、全部選んだ状態で見せる（長押しでコピー）
    area.style.display = 'block';
    area.focus();
    area.select();
    btn.textContent = '下の枠を長押しでコピー';
  }
});
