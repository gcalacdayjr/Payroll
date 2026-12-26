// Toasts are for non-blocking messages only. Errors that stop the user go inline (forms.js).
const toasts = [];
let toastHover = false, audio;
addEventListener('pointerdown', () => { audio ??= new AudioContext(); }, { once: true });
function chime() {
  navigator.vibrate?.(40);
  if (audio?.state !== 'running') return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.frequency.value = 880;
  g.gain.setValueAtTime(0.06, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.15);
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + 0.15);
}
const paused = () => toastHover || document.hidden;
function runTimer(t) {
  clearTimeout(t.timer);
  if (paused()) return;
  t.started = Date.now();
  t.timer = setTimeout(() => dismiss(t), t.left);
}
function holdTimers() {
  for (const t of toasts) {
    if (t.started) t.left = Math.max(1000, t.left - (Date.now() - t.started));
    t.started = 0;
    clearTimeout(t.timer);
  }
}
const resume = () => toasts.forEach(runTimer);
function dismiss(t) {
  clearTimeout(t.timer);
  if (!toasts.includes(t)) return;
  toasts.splice(toasts.indexOf(t), 1);
  t.node.remove();
  if (!toasts.length) toastHover = false;
  stack();
}
const stack = () => toasts.forEach((t, i) => t.node.style.setProperty('--i', toasts.length - 1 - i));
// options: { action: 'Undo', run: () => {} }
function toast(message, options = {}) {
  const box = document.getElementById('toasts');
  let t = toasts.find(x => x.message === message);
  if (t) {
    t.count++;
    dismiss(t);
  } else t = { message, count: 1 };
  // 4 seconds, plus 10 seconds for every 10 words.
  t.left = 4000 + Math.floor(message.split(/\s+/).length / 10) * 10000;
  t.started = 0;
  t.node = document.createElement('div');
  t.node.className = 'toast';
  const text = document.createElement('span');
  text.textContent = t.count > 1 ? `${message} (×${t.count})` : message;
  t.node.append(text);
  const button = (label, run) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    b.onclick = () => { dismiss(t); run?.(); };
    t.node.append(b);
  };
  if (options.action) button(options.action, options.run);
  button('×');
  t.node.lastChild.setAttribute('aria-label', 'Dismiss');
  toasts.push(t);
  if (toasts.length > 3) dismiss(toasts[0]);
  box.append(t.node);
  stack();
  runTimer(t);
  chime();
}
const toastBox = document.getElementById('toasts');
toastBox.onpointerenter = () => { toastHover = true; holdTimers(); };
toastBox.onpointerleave = () => { toastHover = false; resume(); };
document.addEventListener('visibilitychange', () => document.hidden ? holdTimers() : resume());
