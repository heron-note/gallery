// ブートストラップ: 画面の骨組みとロード表示を先に出し、
// 重い本体 (app.js + three.js) はその後で読み込む。
// 本体の読み込みに失敗しても真っ白にはせず、再読み込みを案内する。
const VERSION = '20261218-omochi1';
const bar = document.getElementById('bootBarFill');
const label = document.getElementById('bootLabel');
const percent = document.getElementById('bootPercent');
let current = 4;

window.__setBootProgress = (value, text) => {
  current = Math.max(current, Math.min(100, value));
  if (bar) bar.style.width = current + '%';
  if (percent) percent.textContent = Math.round(current) + '%';
  if (label && text) label.textContent = text;
};
window.__bootVersion = VERSION;

window.__setBootProgress(8, '街の入口を開いています…');
import('./app.js?v=' + VERSION).catch((err) => {
  console.error('boot failed', err);
  if (label) {
    label.textContent = '読み込みに失敗しました。通信を確認して再読み込みしてください。';
  }
  if (bar) bar.style.width = '100%';
  if (percent) percent.textContent = '';
  const retry = document.getElementById('bootRetry');
  if (retry) {
    retry.classList.remove('hidden');
    retry.addEventListener('click', () => location.reload());
  }
});
