import { env } from 'cloudflare:workers';
export class BodyLimit extends Error {}
export async function boundedText(request: Request, max: number): Promise<string> {
  const size = request.headers.get('content-length');
  if (size !== null && (!/^\d+$/.test(size) || Number(size) > max)) throw new BodyLimit();
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let result = '', total = 0;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) { await reader.cancel(); throw new BodyLimit(); }
      result += decoder.decode(value, {stream:true});
    }
    return result + decoder.decode();
  } finally { reader.releaseLock(); }
}
export async function digest(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
export async function allow(scope: string, limit: number, window=900000) {
  const now=Date.now();
  if (crypto.getRandomValues(new Uint8Array(1))[0] < 4) {
    await env.DB!.prepare('DELETE FROM customer_login_limits WHERE scope IN (SELECT scope FROM customer_login_limits WHERE expires_at<=? LIMIT 200)').bind(now).run();
  }
  const row=await env.DB!.prepare(
    'INSERT INTO customer_login_limits VALUES (?,1,?) ON CONFLICT(scope) DO UPDATE SET count=CASE WHEN expires_at<=? THEN 1 ELSE MIN(count+1,?) END, expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END RETURNING count'
  ).bind(scope,now+window,now,limit+1,now).first<{count:number}>();
  return !!row && row.count<=limit;
}
export async function ipScope(request:Request) {
  return digest(request.headers.get('cf-connecting-ip') || 'local');
}
export function localOrigin(url: URL) {
  return ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
}
export function securityHeaders(response: Response, request: Request) {
  const url = new URL(request.url);
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('X-Frame-Options','DENY');
  headers.set('Referrer-Policy','no-referrer');
  headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()');
  if (url.protocol==='https:') headers.set('Strict-Transport-Security','max-age=31536000');
  const privatePath = /^\/(?:api(?:\/|$)|account\.html|orders\.html|pay\/|checkout(?:\/|$))/.test(url.pathname);
  if (privatePath) headers.set('Cache-Control','private, no-store');
  // Framework output retains its hydration scripts; standalone HTML has strict CSP
  // both in response headers and a matching meta tag if served as a static asset.
  if (/^\/(?:storefront|how-to-order|account|orders)\.html$/.test(url.pathname)) {
    const images = url.pathname==='/storefront.html' ? "'self' data: https:" : "'self' data:";
    headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src "+images+"; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  }
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
