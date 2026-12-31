import { randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { env } from 'cloudflare:workers';
import { allow, boundedText, BodyLimit, digest, ipScope, localOrigin } from './security';

const settings = env as unknown as Record<string, string | undefined>;
const cookieName = 'sdal_session';
const token = () => crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
const bytes = (value: string) => new TextEncoder().encode(value);
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

function cookie(request: Request, name: string) {
  return request.headers.get('cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith(name + '='))?.slice(name.length + 1) || '';
}

export async function currentCustomer(request: Request) {
  const session = cookie(request, cookieName);
  if (!env.DB || !/^[a-f0-9]{64}$/.test(session)) return null;
  const account = await env.DB.prepare(
    'SELECT customer_accounts.id, provider, subject FROM customer_sessions JOIN customer_accounts ON customer_accounts.id=account_id WHERE digest=? AND expires_at>?'
  ).bind(await digest(session), Date.now()).first<{ id: string; provider: string; subject: string }>();
  if (!account) return null;
  const managerEmail = settings.ORDER_MANAGER_EMAIL?.trim().toLowerCase();
  return { ...account, manager: !!managerEmail && account.provider === 'email' && account.subject === managerEmail };
}

function setCookie(url: URL, name: string, value: string, age: number) {
  return name + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age +
    (url.protocol === 'https:' ? '; Secure' : '');
}

function redirect(url: URL, path: string, cookies: string[] = []) {
  const headers = new Headers({ Location: new URL(path, url).href, 'Cache-Control': 'no-store' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 303, headers });
}

async function openSession(url: URL, provider: string, subject: string, cookies: string[] = []) {
  const db = env.DB!;
  await db.prepare('INSERT INTO customer_accounts (id,provider,subject) VALUES (?, ?, ?) ON CONFLICT(provider, subject) DO NOTHING')
    .bind(crypto.randomUUID(), provider, subject).run();
  const account = await db.prepare('SELECT id FROM customer_accounts WHERE provider=? AND subject=?')
    .bind(provider, subject).first<{ id: string }>();
  if (!account) throw new Error('Account unavailable');
  const value = token();
  const manager = provider==='email' && subject===settings.ORDER_MANAGER_EMAIL?.trim().toLowerCase();
  const age = manager ? 8 * 3600 : 7 * 86400;
  await db.prepare('DELETE FROM customer_sessions WHERE expires_at<=?').bind(Date.now()).run();
  await db.prepare('INSERT INTO customer_sessions VALUES (?, ?, ?)').bind(
    await digest(value), account.id, Date.now() + age * 1000
  ).run();
  return redirect(url, '/account.html?view=cabinet', [...cookies, setCookie(url, cookieName, value, age)]);
}

function passwordDigest(password: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 }, (error, result) => {
      if (error) reject(error);
      else resolve(result.toString('hex'));
    });
  });
}
function constantMatch(left: string, right: string) {
  return left.length === right.length && timingSafeEqual(bytes(left), bytes(right));
}

export async function accountRequest(request: Request, action: string): Promise<Response> {
  const url = new URL(request.url);
  const db = env.DB;
  const local = localOrigin(url);
  const secure = local || url.protocol === 'https:';
  const origin = local ? url.origin : settings.ACCOUNT_ORIGIN;
  const mailConfigured = !!(secure && origin === url.origin && settings.ACCOUNT_MAIL_KEY && settings.ACCOUNT_MAIL_FROM);
  const localTest = import.meta.env?.DEV === true && local && !mailConfigured && settings.ACCOUNT_LOCAL_TEST === '1';
  const emailEnabled = mailConfigured || localTest;
  const passwordAllowed = secure && origin === url.origin;
  const vkEnabled = !!(secure && origin === url.origin && /^\d+$/.test(settings.VK_ID_APP_ID || ''));
  if (!db) return json({ error: 'Хранилище аккаунтов ещё не подключено.' }, 503);
  if (request.method === 'POST' && (!secure || origin !== url.origin || request.headers.get('origin') !== url.origin)) {
    return json({ error: 'Этот запрос должен быть отправлен с сайта.' }, 403);
  }

  const session = cookie(request, cookieName);
  if (action === 'logout' && request.method === 'POST') {
    if (session) await db.prepare('DELETE FROM customer_sessions WHERE digest=?').bind(await digest(session)).run();
    return new Response(null, { status: 204, headers: { 'Set-Cookie': setCookie(url, cookieName, '', 0) } });
  }
  if (action === 'status' && request.method === 'GET') {
    const account = await currentCustomer(request);
    const profile = account ? await db.prepare('SELECT display_name, avatar FROM customer_accounts WHERE id=?')
      .bind(account.id).first<{ display_name: string | null; avatar: string | null }>() : null;
    return json({ emailEnabled, passwordAllowed, vkEnabled, localTest, account: account && {
      provider: account.provider, email: account.provider === 'email' ? account.subject : undefined, manager: account.manager,
      displayName: profile?.display_name || '', avatar: profile?.avatar || null
    } });
  }
  if (action === 'profile' && request.method === 'POST') {
    const account = await currentCustomer(request);
    if (!account) return json({ error: 'Войдите, чтобы изменить профиль.' }, 401);
    if (Number(request.headers.get('content-length')) > 90000) return json({ error: 'Фотография слишком большая.' }, 413);
    if (!await allow('profile:'+account.id, 12)) return json({error:'Слишком много изменений профиля.'},429);
    let raw: string; try { raw=await boundedText(request, 90000); } catch { return json({error:'Фотография слишком большая или повреждена.'},413); }
    let body: { displayName?: unknown; avatar?: unknown } | null;
    try { body = JSON.parse(raw); } catch { return json({ error: 'Некорректный профиль.' }, 400); }
    const displayName = typeof body?.displayName === 'string' ? body.displayName.trim().replace(/\s+/g, ' ') : '';
    if (!displayName || [...displayName].length > 40 || /[\u0000-\u001f\u007f-\u009f]/.test(displayName)) {
      return json({ error: 'Укажите имя длиной от 1 до 40 символов.' }, 400);
    }
    const avatar = body?.avatar;
    if (avatar !== undefined && avatar !== null &&
      (typeof avatar !== 'string' || avatar.length > 88000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(avatar))) {
      return json({ error: 'Не удалось сохранить фото. Выберите другое изображение.' }, 400);
    }
    if (avatar === undefined) {
      await db.prepare('UPDATE customer_accounts SET display_name=? WHERE id=?').bind(displayName, account.id).run();
    } else {
      await db.prepare('UPDATE customer_accounts SET display_name=?, avatar=? WHERE id=?').bind(displayName, avatar, account.id).run();
    }
    return json({ ok: true, displayName });
  }
  if (action === 'captcha' && request.method === 'GET') {
    if (!emailEnabled) return json({ error: 'Регистрация пока недоступна.' }, 503);
    const scope = await ipScope(request);
    if (!await allow('captcha:' + scope, 30)) return json({ error: 'Слишком много запросов. Попробуйте позже.' }, 429);
    const left = randomInt(2, 10);
    const right = randomInt(1, 10);
    const id = token();
    const now = Date.now();
    await db.batch([
      db.prepare('DELETE FROM customer_registration_captcha WHERE expires_at<=?').bind(now),
      db.prepare('INSERT INTO customer_registration_captcha (id,answer,scope,expires_at) VALUES (?,?,?,?)')
        .bind(id, left + right, scope, now + 300000)
    ]);
    return json({ id, question: left + ' + ' + right + ' = ?' });
  }
  if (request.method === 'POST' && ['register', 'verify', 'login'].includes(action)) {
    if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return json({error:'Неверный формат запроса.'},415);
    let raw:string; try { raw=await boundedText(request,4096); } catch { return json({error:'Слишком длинный запрос.'},413); }
    const form = new URLSearchParams(raw);
    const ip = await ipScope(request);
    const now = Date.now();

    if (action === 'verify') {
      const challenge = form.get('challenge') || '';
      const code = form.get('code') || '';
      if (!emailEnabled || !/^[a-f0-9]{64}$/.test(challenge) || !/^\d{6}$/.test(code)) {
        return json({ error: 'Введите шестизначный код.' }, 400);
      }
      if (!await allow('verify:' + ip, 30)) return json({ error: 'Слишком много попыток.' }, 429);
      const candidate = await digest((settings.ACCOUNT_MAIL_KEY || '') + ':' + challenge + ':' + code);
      const key = await digest(challenge);
      const row = await db.prepare(
        'UPDATE customer_registration_codes SET attempts=attempts+1 WHERE challenge=? AND expires_at>? AND attempts<5 RETURNING email, password_hash, code_digest'
      ).bind(key, now).first<{ email: string; password_hash: string; code_digest: string }>();
      if (!row || !constantMatch(candidate, row.code_digest)) {
        return json({ error: 'Код неверный, истёк или исчерпаны попытки. Проверьте код или запросите новый.' }, 400);
      }
      const consumed = await db.prepare('DELETE FROM customer_registration_codes WHERE challenge=? RETURNING challenge').bind(key).first();
      if (!consumed) return json({ error: 'Код уже использован. Попробуйте войти.' }, 400);
      const registered = await db.prepare(
        "INSERT INTO customer_accounts (id,provider,subject,password_hash) VALUES (?,'email',?,?) " +
        'ON CONFLICT(provider,subject) DO UPDATE SET password_hash=excluded.password_hash WHERE customer_accounts.password_hash IS NULL RETURNING id'
      ).bind(crypto.randomUUID(), row.email, row.password_hash).first();
      if (!registered) return json({ error: 'У аккаунта уже есть пароль. Войдите с ним.' }, 409);
      return openSession(url, 'email', row.email);
    }

    const email = (form.get('email') || '').trim().toLowerCase();
    const password = form.get('password') || '';
    if (!passwordAllowed || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      password.length > 128 || password.length < (action === 'register' ? 12 : 1)) {
      return json({ error: 'Проверьте почту и пароль. Для регистрации нужно от 12 до 128 символов.' }, 400);
    }
    if (localTest && !email.endsWith('@example.test')) {
      return json({ error: 'Для локальной проверки используйте адрес в домене example.test.' }, 400);
    }
    if (action === 'register') {
      if (!emailEnabled) return json({ error: 'Отправка писем ещё не настроена.' }, 503);
      if (form.get('privacyAccepted') !== 'yes') return json({error:'Подтвердите согласие на обработку данных.'},400);
      const captcha = form.get('captcha') || '';
      const answer = form.get('captchaAnswer')?.trim() || '';
      const check = /^[a-f0-9]{64}$/.test(captcha) && /^\d{1,2}$/.test(answer) ? await db.prepare(
        'DELETE FROM customer_registration_captcha WHERE id=? AND scope=? AND expires_at>? RETURNING answer'
      ).bind(captcha, ip, now).first<{ answer: number }>() : null;
      if (!check || check.answer !== Number(answer)) {
        return json({ error: 'Ответ на проверочный вопрос неверен или устарел. Решите новый пример.' }, 400);
      }
    }
    if (!await allow(action + ':ip:' + ip, 15) || !await allow(action + ':email:' + await digest(email), action === 'login' ? 8 : 3)) {
      return json({ error: 'Слишком много попыток. Попробуйте позже.' }, 429);
    }
    if (!await allow('auth:global', 100,60000)) return json({error:'Сервис временно перегружен. Повторите через минуту.'},429);
    if (action === 'login') {
      const row = await db.prepare("SELECT password_hash FROM customer_accounts WHERE provider='email' AND subject=?")
        .bind(email).first<{ password_hash: string | null }>();
      const [salt, expected] = (/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(row?.password_hash || '') ? row!.password_hash! : '00000000000000000000000000000000:' + '0'.repeat(64)).split(':');
      const actual = await passwordDigest(password, salt);
      if (!constantMatch(actual, expected) || !row?.password_hash) {
        return json({ error: 'Неверный email или пароль.' }, 401);
      }
      return openSession(url, 'email', email);
    }
    const salt = token().slice(0, 32);
    const passwordHash = salt + ':' + await passwordDigest(password, salt);
    const code = String(randomInt(1000000)).padStart(6, '0');
    const challenge = token();
    const key = await digest(challenge);
    const codeDigest = await digest((settings.ACCOUNT_MAIL_KEY || '') + ':' + challenge + ':' + code);
    await db.batch([
      db.prepare('DELETE FROM customer_registration_codes WHERE expires_at<=?').bind(now),
      db.prepare('INSERT INTO customer_registration_codes(challenge,email,password_hash,code_digest,expires_at) VALUES (?,?,?,?,?)')
        .bind(key, email, passwordHash, codeDigest, now + 600000)
    ]);
    if (localTest) return json({ challenge, testCode: code });
    try {
      const sent = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: 'Bearer ' + settings.ACCOUNT_MAIL_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: settings.ACCOUNT_MAIL_FROM, to: [email], subject: 'Код регистрации — Сдал в срок',
          text: 'Ваш код: ' + code + '. Он действует 10 минут. Если вы не регистрировались, проигнорируйте письмо.' }), signal: AbortSignal.timeout(8000)
      });
      if (sent.ok) return json({ challenge });
    } catch {
      // The challenge is removed below on any delivery failure.
    }
    await db.prepare('DELETE FROM customer_registration_codes WHERE challenge=?').bind(key).run();
    return json({ error: 'Код не отправлен. Попробуйте позже.' }, 502);
  }

  if (action === 'confirm' && request.method === 'POST') {
    let raw:string; try {raw=await boundedText(request,256);} catch {return json({error:'Некорректная ссылка.'},400);}
    const form = new URLSearchParams(raw);
    const value = form.get('token') || '';
    const link = /^[rl]?[a-f0-9]{64}$/.test(value) ? await db.prepare(
      'DELETE FROM customer_login_links WHERE digest=? AND expires_at>? RETURNING email'
    ).bind(await digest(value), Date.now()).first<{ email: string }>() : null;
    if (!link) return redirect(url, '/account.html?view=login&loginError=1');
    if (value.startsWith('l')) {
      const account = await db.prepare("SELECT id FROM customer_accounts WHERE provider='email' AND subject=?")
        .bind(link.email).first();
      if (!account) return redirect(url, '/account.html?view=register&registrationRequired=1');
    }
    return openSession(url, 'email', link.email);
  }
  if (action === 'vk' && request.method === 'GET' && vkEnabled) {
    const state = token();
    const verifier = token();
    const result = await crypto.subtle.digest('SHA-256', bytes(verifier));
    const challenge = btoa(String.fromCharCode(...new Uint8Array(result))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    const callback = new URL('/api/account/vk-callback', origin);
    const authorize = new URL('https://id.vk.ru/authorize');
    authorize.search = new URLSearchParams({ response_type: 'code', client_id: settings.VK_ID_APP_ID!,
      redirect_uri: callback.href, state, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
    return redirect(url, authorize.href, [setCookie(url, 'sdal_vk', state + '.' + verifier, 600)]);
  }
  if (action === 'vk-callback' && request.method === 'GET' && vkEnabled) {
    const clear = setCookie(url, 'sdal_vk', '', 0);
    const failed = () => redirect(url, '/account.html?view=login&loginError=1', [clear]);
    const [state, verifier] = cookie(request, 'sdal_vk').split('.');
    const code = url.searchParams.get('code');
    const deviceId = url.searchParams.get('device_id');
    if (!state || !verifier || state !== url.searchParams.get('state') || !code || !deviceId) return failed();
    const endpoint = new URL('https://id.vk.ru/oauth2/auth');
    endpoint.search = new URLSearchParams({ grant_type: 'authorization_code', client_id: settings.VK_ID_APP_ID!,
      redirect_uri: new URL('/api/account/vk-callback', origin).href, code_verifier: verifier,
      device_id: deviceId, state }).toString();
    const result = await fetch(endpoint, { method: 'POST', body: new URLSearchParams({ code }) });
    if (!result.ok) return failed();
    const response = await result.json() as { user_id?: number; state?: string; access_token?: string };
    if (response.state !== state || !response.access_token || !/^\d+$/.test(String(response.user_id))) return failed();
    return openSession(url, 'vk', String(response.user_id), [clear]);
  }
  return json({ error: 'Способ входа пока недоступен.' }, 404);
}
