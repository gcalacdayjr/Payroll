// Floating labels, check on leaving a field, clear on typing, summary on top, numeric keypads.
const KEYPADS = { rate: 'decimal', custom: 'decimal', mobile: 'tel', emergency_phone: 'tel', account_no: 'numeric',
  sss_no: 'numeric', philhealth_no: 'numeric', pagibig_no: 'numeric', tin: 'numeric' };
let errorId = 0;
for (const field of document.querySelectorAll('input, select')) {
  const mode = KEYPADS[field.name];
  if (mode) field.inputMode = mode;
  if (mode === 'numeric') field.pattern = '[0-9 \\-]*';
  const label = field.closest('label');
  if (!label || ['checkbox', 'file', 'hidden'].includes(field.type)) continue;
  const text = [...label.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
  if (!text) continue;
  const span = document.createElement('span');
  span.textContent = text.textContent.trim();
  text.remove();
  if (field.tagName === 'INPUT') field.placeholder = ' ';
  label.classList.add('float');
  field.after(span);
}
function fieldMessage(f) {
  const v = f.validity;
  if (v.valueMissing) return 'This field is required.';
  if (v.tooShort) return `Use at least ${f.minLength} characters.`;
  if (v.typeMismatch) return f.type === 'email' ? 'Enter an email like name@example.com.' : 'Enter a full link starting with https://';
  if (v.patternMismatch) return KEYPADS[f.name] === 'numeric' ? 'Use numbers, spaces or dashes only.' : 'Use letters, numbers, dot, dash or underscore (3 to 40).';
  if (v.badInput) return 'Enter a number.';
  if (v.rangeUnderflow) return `Enter ${f.min} or more.`;
  if (v.stepMismatch) return 'Use no more than 2 decimal places.';
  return f.validationMessage;
}
function clearError(f) {
  f.removeAttribute('aria-invalid');
  f.removeAttribute('aria-describedby');
  f.closest('label')?.querySelector('.error')?.remove();
  const form = f.form, summary = form?.querySelector('.summary');
  summary?.querySelector(`[data-for="${f.dataset.error}"]`)?.remove();
  if (summary && !summary.querySelector('li')) summary.remove();
}
function setError(f, message) {
  clearError(f);
  f.dataset.error ||= 'e' + ++errorId;
  const small = Object.assign(document.createElement('small'), { className: 'error', id: f.dataset.error, textContent: message });
  f.setAttribute('aria-invalid', 'true');
  f.setAttribute('aria-describedby', small.id);
  (f.closest('label') ?? f.parentElement).append(small);
}
function summarize(form, entries) {
  form.querySelector('.summary')?.remove();
  const box = Object.assign(document.createElement('div'), { className: 'summary', tabIndex: -1 });
  box.setAttribute('role', 'alert');
  const list = document.createElement('ul');
  for (const [field, message] of entries) {
    const li = document.createElement('li');
    const b = Object.assign(document.createElement('button'), { type: 'button' });
    b.textContent = field ? `${field.closest('label')?.querySelector('span')?.textContent ?? field.name}: ${message}` : message;
    if (field) {
      li.dataset.for = field.dataset.error;
      b.onclick = () => { field.dispatchEvent(new CustomEvent('reveal', { bubbles: true })); field.closest('details')?.setAttribute('open', ''); field.focus(); };
    }
    li.append(b);
    list.append(li);
  }
  box.append(Object.assign(document.createElement('strong'), { textContent: 'Please fix the following:' }), list);
  form.prepend(box);
  box.scrollIntoView({ block: 'center' });
  box.focus();
}
// A blocking error from the server or the app, shown on the form and beside the field.
function formError(form, message, name) {
  const field = name ? form.elements.namedItem(name) ?? document.getElementById(name) : null;
  if (field) setError(field, message);
  summarize(form, [[field, message]]);
}
function blockError(node, message) {
  node.parentElement.querySelector(':scope > .blocked')?.remove();
  const p = Object.assign(document.createElement('p'), { className: 'error blocked', textContent: message });
  p.setAttribute('role', 'alert');
  node.after(p);
  setTimeout(() => addEventListener('click', () => p.remove(), { once: true }));
}
const isField = f => f.form && f.willValidate && !['checkbox', 'file', 'submit', 'button'].includes(f.type);
addEventListener('focusout', ({ target: f }) => { if (isField(f) && !f.validity.valid) setError(f, fieldMessage(f)); });
addEventListener('input', ({ target: f }) => { if (f.dataset?.error) clearError(f); });
addEventListener('reset', ({ target }) => target.querySelectorAll('[data-error]').forEach(clearError), true);
const invalid = new Map();
addEventListener('invalid', ev => {
  ev.preventDefault();
  const f = ev.target, form = f.form;
  setError(f, fieldMessage(f));
  f.closest('details')?.setAttribute('open', '');
  if (!invalid.has(form)) {
    invalid.set(form, []);
    queueMicrotask(() => { summarize(form, invalid.get(form)); invalid.delete(form); });
  }
  invalid.get(form).push([f, fieldMessage(f)]);
}, true);
