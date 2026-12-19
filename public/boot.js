// ブートストラップ: 画面の骨組みとロード表示を先に出し、
// 重い本体 (app.js + three.js) はその後で読み込む。
// 本体の読み込みに失敗しても真っ白にはせず、再読み込みを案内する。
// 原則: ロードのために動かない機能があっては本末転倒。ただし
// ロード中画面が出ている間、上部のボタンは操作できない (index.html
// の booting + inert)。移動・視点スティックとWASD／矢印／Vキーは
// 本体がまだ来ていなくてもここで受け付け、本体が使えるように
// なった時点でそのまま引き継ぐ。ロードが終わった直後から上部の
// ボタンも含めて全て効く。
const VERSION = '20261219-login2';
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

const earlyInput = {
  ready: false,
  actions: [],
  keys: {},
  joysticks: {
    joystick: { active: false, id: null, x: 0, y: 0 },
    viewJoystick: { active: false, id: null, x: 0, y: 0 },
  },
};
window.__earlyInput = earlyInput;

function bindEarlyJoystick(elId, stickId) {
  const el = document.getElementById(elId);
  const stick = document.getElementById(stickId);
  const state = earlyInput.joysticks[elId];
  if (!el || !stick || !state) return;
  const update = (event) => {
    const rect = el.getBoundingClientRect();
    let dx = event.clientX - (rect.left + rect.width / 2);
    let dy = event.clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(dx, dy);
    const max = Math.max(1, rect.width / 2 - 8);
    if (len > max) {
      dx = dx / len * max;
      dy = dy / len * max;
    }
    state.x = dx / max;
    state.y = dy / max;
    stick.style.transform =
      'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px))';
  };
  const end = (event) => {
    if (earlyInput.ready || !state.active || event.pointerId !== state.id) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    state.active = false;
    state.id = null;
    state.x = 0;
    state.y = 0;
    stick.style.transform = 'translate(-50%,-50%)';
  };
  el.addEventListener('pointerdown', (event) => {
    if (earlyInput.ready) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    state.active = true;
    state.id = event.pointerId;
    try { el.setPointerCapture(event.pointerId); } catch (e) { /* 捕捉できなくても状態は保持する */ }
    update(event);
  }, true);
  el.addEventListener('pointermove', (event) => {
    if (earlyInput.ready || !state.active || event.pointerId !== state.id) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    update(event);
  }, true);
  el.addEventListener('pointerup', end, true);
  el.addEventListener('pointercancel', end, true);
}
bindEarlyJoystick('joystick', 'stick');
bindEarlyJoystick('viewJoystick', 'viewStick');

const EARLY_KEYS = new Set([
  'w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
  'shift',
]);
function isTextEntry(target) {
  return !!target && (target.isContentEditable ||
    target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT');
}
window.addEventListener('keydown', (event) => {
  if (earlyInput.ready || isTextEntry(event.target)) return;
  const key = String(event.key || '').toLowerCase();
  if (key === 'v') {
    if (!event.repeat) earlyInput.actions.push('btnCamera');
    return;
  }
  if (!EARLY_KEYS.has(key)) return;
  earlyInput.keys[key] = true;
  if (key.startsWith('arrow')) event.preventDefault();
}, true);
window.addEventListener('keyup', (event) => {
  if (earlyInput.ready) return;
  const key = String(event.key || '').toLowerCase();
  if (EARLY_KEYS.has(key)) earlyInput.keys[key] = false;
}, true);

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
