const form = document.querySelector('#request-form');
const select = form.elements.namedItem('service');
const servicePicker = document.createElement('details');
servicePicker.className = 'service-picker';
const pickerToggle = document.createElement('summary');
const pickerLabel = document.createElement('span');
pickerToggle.append(pickerLabel);
const serviceOptions = document.createElement('div');
serviceOptions.className = 'service-options';
serviceOptions.setAttribute('role', 'group');
serviceOptions.setAttribute('aria-label', 'Виды работ');
const optionButtons = [];
for (const option of select.options) {
  if (!option.value) continue;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = option.text;
  button.addEventListener('click', () => {
    select.value = option.value;
    updatePicker();
    servicePicker.open = false;
    pickerToggle.focus();
  });
  optionButtons.push({ button, value: option.value });
  serviceOptions.append(button);
}
function updatePicker() {
  const label = select.selectedOptions[0].text;
  pickerLabel.textContent = label;
  pickerToggle.setAttribute('aria-label', 'Вид работы: ' + label);
  for (const {button, value} of optionButtons) {
    button.setAttribute('aria-pressed', String(value === select.value));
  }
}
servicePicker.append(pickerToggle, serviceOptions);
const nativeLabel = select.closest('label');
const fieldTitle = document.createElement('span');
fieldTitle.className = 'picker-field-title';
fieldTitle.textContent = 'Вид работы';
nativeLabel.after(fieldTitle, servicePicker);
nativeLabel.hidden = true;
servicePicker.addEventListener('keydown', event => {
  if (event.key === 'Escape' && servicePicker.open) {
    servicePicker.open = false;
    pickerToggle.focus();
  }
});
document.addEventListener('click', event => {
  if (!servicePicker.contains(event.target)) servicePicker.open = false;
});
updatePicker();
document.querySelectorAll('[data-service]').forEach(link => {
  link.addEventListener('click', () => {
    select.value = link.dataset.service; updatePicker();
    pickerToggle.focus({ preventScroll: true });
  });
});

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const motionToggle = document.querySelector('#motion-toggle');
const isLocalPreview = true;
if (!isLocalPreview) motionToggle.remove();
else motionToggle.hidden = !reducedMotion.matches;
if (isLocalPreview) motionToggle.addEventListener('click', () => {
  const enabled = document.documentElement.toggleAttribute('data-card-motion');
  motionToggle.setAttribute('aria-pressed', String(enabled));
});
document.querySelectorAll('.catalog article').forEach(card => {
  card.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || (reducedMotion.matches && !document.documentElement.hasAttribute('data-card-motion'))) return;
    const bounds = card.getBoundingClientRect();
    const relative = (value, edge, span) => Math.max(-.5, Math.min(.5, (value - edge) / span - .5));
    const x = relative(event.clientX, bounds.left, bounds.width);
    const y = relative(event.clientY, bounds.top, bounds.height);
    card.style.setProperty('--tilt-x', (-y * 10) + 'deg');
    card.style.setProperty('--tilt-y', (x * 10) + 'deg');
  });
  const resetTilt = () => {
    card.style.removeProperty('--tilt-x');
    card.style.removeProperty('--tilt-y');
  };
  card.addEventListener('pointerleave', resetTilt);
  card.addEventListener('pointercancel', resetTilt);
});
const orderStatus = document.querySelector('#request-status');
const orderLogin = document.querySelector('#request-login');
const orderAuth = document.querySelector('#request-auth');
const orderEmail = document.querySelector('#request-email');
const orderVk = document.querySelector('#request-vk');

const draftKey = 'sdal-order-draft';
function saveDraft(fields = new FormData(form)) {
  try { sessionStorage.setItem(draftKey, JSON.stringify({savedAt:Date.now(),fields:Object.fromEntries(fields)})); } catch {}
}
orderLogin.addEventListener('click', event => {
  if (!orderEmail.reportValidity()) {
    event.preventDefault();
    return;
  }
  saveDraft();
  try { sessionStorage.setItem('sdal-login-email', orderEmail.value.trim()); } catch {}
});
orderEmail.addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    orderLogin.click();
  }
});
orderVk.addEventListener('click', () => {
  saveDraft();
  location.assign('account.html?view=login');
});
let draftId;
try {
  const saved = JSON.parse(sessionStorage.getItem(draftKey));
  const draft = saved && Number.isFinite(saved.savedAt) && Date.now()-saved.savedAt<30*60000 ? saved.fields : null;
  if(!draft) sessionStorage.removeItem(draftKey);
  if (draft) {
    for (const name of ['service', 'topic', 'deadline', 'details']) {
      if (typeof draft[name] === 'string') form.elements[name].value = draft[name];
    }
    draftId = draft.id;
    updatePicker();
  }
} catch {}
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (location.protocol === 'file:') {
    orderStatus.textContent = 'Чтобы отправить заявку и открыть переписку, откройте сайт через локальный сервер.';

    return;
  }
  const button = form.querySelector('[type=submit]');
  const fields = new URLSearchParams(new FormData(form));
  draftId ||= crypto.randomUUID();
  fields.set('id', draftId);
  button.disabled = true;
  orderStatus.textContent = '';

  try {
    const response = await demoFetch('/api/orders', {method:'POST',body:fields});
    if (response.status === 401) {
      saveDraft(fields);
      orderStatus.textContent = 'Войдите или зарегистрируйтесь, чтобы оформить заявку и открыть чат.';
      return;
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    try { sessionStorage.removeItem(draftKey); } catch {}
    location.assign('orders.html?id=' + encodeURIComponent(data.id));
  } catch (error) {
    orderStatus.textContent = error.message || 'Не удалось отправить заявку.';
  } finally {
    button.disabled = false;
  }
});
if (location.protocol !== 'file:') {
  demoFetch('/api/account/status').then(response => response.ok ? response.json() : null).then(async data => {
    orderVk.disabled = !data?.vkEnabled;
    document.querySelector('#request-vk-option').hidden = true;
    if (!data?.account) return;
    orderAuth.hidden = true;
    const nav = document.querySelector('.header-account');
    nav.querySelector('[href$="view=register"]').hidden = true;
    const account = nav.querySelector('[href$="view=login"]');
    const { showProfileLink } = await import('./profile-ui.js');
    showProfileLink(account, data.account);
  }).catch(() => {});
}
