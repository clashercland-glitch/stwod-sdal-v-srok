import { profileAvatar, prepareAvatar } from './profile-ui.js';
const params = new URLSearchParams(location.search);
const view = params.get('view');
const register = view === 'register';
const title = document.querySelector('#title');
const intro = document.querySelector('#intro');
const emailForm = document.querySelector('#email-form');
const profileForm = document.querySelector('#profile-form');
const profileStatus = document.querySelector('#profile-status');
const profilePreview = document.querySelector('.profile-preview');
const removePhoto = profileForm.querySelector('.profile-remove');
const saveProfile = profileForm.querySelector('[type=submit]');
let profilePhoto = null;
let photoChanged = false;

function drawProfile() {
  const name = profileForm.elements.displayName.value.trim();
  profilePreview.replaceChildren(profileAvatar(name, profilePhoto));
  document.querySelector('#profile-name').textContent = name || 'Ваш профиль';
  removePhoto.hidden = !profilePhoto;
}
profileForm.elements.displayName.addEventListener('input', drawProfile);
profileForm.elements.photo.addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  saveProfile.disabled = true;
  try {
    profilePhoto = await prepareAvatar(file);
    photoChanged = true;
    profileStatus.textContent = '';
    drawProfile();
  } catch (error) {
    event.target.value = '';
    profileStatus.textContent = error.message;
  } finally {
    saveProfile.disabled = false;
  }
});
removePhoto.addEventListener('click', () => {
  profilePhoto = null;
  photoChanged = true;
  profileForm.elements.photo.value = '';
  drawProfile();
});
profileForm.addEventListener('submit', async event => {
  event.preventDefault();
  saveProfile.disabled = true;
  const update = {displayName:profileForm.elements.displayName.value};
  if (photoChanged) update.avatar = profilePhoto;
  try {
    const response = await demoFetch('/api/account/profile', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(update)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    profileForm.elements.displayName.value = data.displayName;
    photoChanged = false;
    drawProfile();
    profileStatus.textContent = 'Профиль сохранён.';
  } catch (error) {
    profileStatus.textContent = error.message || 'Не удалось сохранить профиль.';
  } finally {
    saveProfile.disabled = false;
  }
});
try {
  const email = sessionStorage.getItem('sdal-login-email');
  sessionStorage.removeItem('sdal-login-email');
  if (email) emailForm.elements.email.value = email;
} catch {}
const status = document.querySelector('#status');
const alternate = document.querySelector('#alternate');
const codeForm = document.querySelector('#code-form');
let challenge = '';
const confirmation = document.querySelector('#confirmation');
const captcha = document.querySelector('#registration-captcha');
const captchaQuestion = document.querySelector('#captcha-question');
const captchaRefresh = document.querySelector('#captcha-refresh');
const emailSubmit = emailForm.querySelector('[type=submit]');
async function refreshCaptcha() {
  emailSubmit.disabled = true;
  captchaRefresh.disabled = true;
  emailForm.elements.captcha.value = '';
  emailForm.elements.captchaAnswer.value = '';
  captchaQuestion.textContent = 'Загружаем пример…';
  try {
    const response = await demoFetch('/api/account/captcha');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    captchaQuestion.textContent = 'Сколько будет ' + data.question;
    emailForm.elements.captcha.value = data.id;
    emailSubmit.disabled = false;
  } catch (error) {
    captchaQuestion.textContent = error.message || 'Не удалось загрузить пример.';
  } finally {
    captchaRefresh.disabled = false;
  }
}
captchaRefresh.addEventListener('click', refreshCaptcha);
const vkOption = document.querySelector('#vk-option');
const vkButton = document.querySelector('#vk');
const separator = document.querySelector('#auth-separator');
vkButton.addEventListener('click', () => location.assign('account.html?view=login'));

async function showPage() {
  const token = /^#login=([rl]?[a-f0-9]{64})$/.exec(location.hash)?.[1];
  if (view === 'confirm' && token) {
    title.textContent = token.startsWith('r') ? 'Подтвердите регистрацию' : 'Подтвердите вход';
    intro.textContent = 'Чтобы продолжить, подтвердите переход по одноразовой ссылке.';
    confirmation.elements.token.value = token;
    confirmation.hidden = false;
    return;
  }
  const response = await demoFetch('/api/account/status');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  if (data.account) {
    title.textContent = 'Личный кабинет';
    document.title = 'Личный кабинет — Сдал в срок';
    document.querySelector('main').classList.add('account-cabinet');
    document.querySelector('#identity').textContent = data.account.email || 'Демонстрационный профиль';
    document.querySelector('#cabinet').hidden = false;
    profileForm.elements.displayName.value = data.account.displayName || '';
    profilePhoto = data.account.avatar || null;
    drawProfile();
    document.querySelector('#manager-orders').hidden = !data.account.manager;
    try { document.querySelector('#order-draft').hidden = !sessionStorage.getItem('sdal-order-draft'); } catch {}
    return;
  }

  const heading = register ? 'Регистрация' : 'Вход';
  title.textContent = heading;
  document.title = heading + ' — Сдал в срок';
  intro.textContent = register ? 'Выберите вымышленную роль и подтвердите регистрацию демонстрационным кодом.' : 'Выберите вымышленную роль и войдите с демо-паролем.';
  const password = emailForm.elements.password;
  password.autocomplete = register ? 'new-password' : 'current-password';
  password.minLength = register ? 12 : 1;
  emailSubmit.textContent = register ? 'Получить код' : 'Войти';
  alternate.href = 'account.html?view=' + (register ? 'login' : 'register');
  alternate.textContent = register ? 'Войти' : 'Зарегистрироваться';
  alternate.hidden = false;
  emailForm.hidden = register ? !data.emailEnabled : !data.passwordAllowed;
  if (register && data.emailEnabled) {
    const consent=document.querySelector('#registration-consent'); consent.hidden=false; consent.querySelector('input').disabled=false; consent.querySelector('input').required=true;
    captcha.hidden = false;
    captcha.disabled = false;
    await refreshCaptcha();
  }
  vkOption.hidden = true;
  vkButton.disabled = !data.vkEnabled;
  document.querySelector('#vk-note').hidden = data.vkEnabled;
  separator.hidden = vkOption.hidden || emailForm.hidden;
  if (data.localTest) intro.textContent += ' Все данные остаются только в этой вкладке.';
  if (params.has('registrationRequired')) status.textContent = 'Сначала зарегистрируйтесь с этой почтой.';
  else if (params.has('loginError') || view === 'confirm') status.textContent = 'Ссылка недействительна или уже использована. Запросите новую.';
  else if (register && !data.emailEnabled) status.textContent = 'Отправка кодов пока недоступна.';
}

confirmation.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = confirmation.querySelector('button');
  submit.disabled = true;
  try {
    const response = await demoFetch(confirmation.action, {
      method: 'POST', body: new URLSearchParams(new FormData(confirmation))
    });
    if (!response.ok || !response.redirected) throw new Error();
    location.replace(response.url);
  } catch {
    status.textContent = 'Не удалось подтвердить ссылку. Попробуйте ещё раз.';
    submit.disabled = false;
  }
});

emailForm.addEventListener('submit', async event => {
  event.preventDefault();
  emailSubmit.disabled = true;
  captchaRefresh.disabled = true;
  status.textContent = register ? 'Отправляем код…' : 'Входим…';
  try {
    const body = new URLSearchParams(new FormData(emailForm));
    const response = await demoFetch('/api/account/' + (register ? 'register' : 'login'), {method:'POST', body});
    if (response.ok && response.redirected) {
      location.replace(response.url);
      return;
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    challenge = data.challenge;
    emailForm.reset();
    emailForm.hidden = true;
    vkOption.hidden = true;
    separator.hidden = true;
    codeForm.hidden = false;
    title.textContent = 'Подтвердите регистрацию';
    intro.textContent = 'Введите шестизначный код из демонстрационного окна.';
    const localCode = document.querySelector('#local-code');
    const hasLocalCode = /^\d{6}$/.test(data.testCode || '');
    localCode.hidden = !hasLocalCode;
    document.querySelector('#local-code-value').textContent = hasLocalCode ? data.testCode : '';
    status.textContent = hasLocalCode ? '' : 'Проверьте демонстрационный код.';
    codeForm.elements.code.focus();
  } catch (error) {
    status.textContent = error.message || 'Не удалось выполнить запрос.';
    if (register) await refreshCaptcha();
  } finally {
    emailSubmit.disabled = register && !emailForm.elements.captcha.value;
    captchaRefresh.disabled = false;
  }
});
codeForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = codeForm.querySelector('button');
  submit.disabled = true;
  try {
    const body = new URLSearchParams(new FormData(codeForm));
    body.set('challenge', challenge);
    const response = await demoFetch('/api/account/verify', {method:'POST',body});
    if (response.ok && response.redirected) {
      location.replace(response.url);
      return;
    }
    const data = await response.json();
    status.textContent = data.error || 'Не удалось подтвердить код.';
  } catch {
    status.textContent = 'Не удалось подтвердить код. Попробуйте ещё раз.';
  } finally {
    submit.disabled = false;
  }
});
document.querySelector('#logout').addEventListener('click', async () => {
  try {
    const response = await demoFetch('/api/account/logout',{method:'POST'});
    if (!response.ok) throw new Error();
    try { sessionStorage.removeItem('sdal-order-draft'); sessionStorage.removeItem('sdal-login-email'); } catch {}
    location.replace('account.html?view=login');
  } catch {
    status.textContent = 'Не удалось выйти. Попробуйте ещё раз.';
  }
});
showPage().catch(error => { status.textContent = error.message || 'Не удалось загрузить аккаунт.'; });
