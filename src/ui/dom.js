export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'style') Object.assign(node.style, v);
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

/** Selects one chip in a group and reports the chosen dataset value. */
export function chipGroup(container, attr, onPick) {
  container.addEventListener('click', (e) => {
    const chip = e.target.closest(`[data-${attr}]`);
    if (!chip || !container.contains(chip)) return;
    $$(`[data-${attr}]`, container).forEach((c) => c.classList.toggle('active', c === chip));
    onPick(chip.dataset[attr]);
  });
}

/** Text/confirm modal that resolves to the entered string, or null if cancelled. */
export function showModal({ title, text = '', value = null, okLabel = 'Aceptar' }) {
  const modal = $('#modal');
  $('#modal-title').textContent = title;
  $('#modal-text').textContent = text;
  const input = $('#modal-input');
  input.hidden = value === null;
  input.value = value ?? '';
  $('#modal-ok').textContent = okLabel;
  modal.hidden = false;

  return new Promise((resolve) => {
    const done = (result) => {
      modal.hidden = true;
      $('#modal-ok').removeEventListener('click', ok);
      $('#modal-cancel').removeEventListener('click', cancel);
      resolve(result);
    };
    const ok = () => done(value === null ? true : input.value);
    const cancel = () => done(null);
    $('#modal-ok').addEventListener('click', ok);
    $('#modal-cancel').addEventListener('click', cancel);
  });
}

export const money = (n) => `${Math.round(n).toLocaleString('es-ES')} €`;
