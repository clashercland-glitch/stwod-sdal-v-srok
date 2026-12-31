import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { registerHooks } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>/^\d+.*\.sql$/.test(f)).sort()) db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
const d1={
  prepare(sql){
    const statement=db.prepare(sql); const wrap=(args=[])=>({
      bind:(...values)=>wrap(values), first:async()=>statement.get(...args)??null,
      all:async()=>({results:statement.all(...args)}),run:async()=>({success:true,...statement.run(...args)})
    });return wrap();
  },
  async batch(statements){db.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}
};
globalThis.__LOCAL_TEST_ENV={DB:d1,ACCOUNT_ORIGIN:'https://fixture.example.test',ACCOUNT_MAIL_KEY:'dummy-test-not-a-secret',ACCOUNT_MAIL_FROM:'test@example.test',ORDER_MANAGER_EMAIL:'manager@example.test'};
registerHooks({resolve(specifier,ctx,next){if(specifier==='cloudflare:workers')return {url:'data:text/javascript,export const env=globalThis.__LOCAL_TEST_ENV',shortCircuit:true};if(/^\.\/(security|customer-account)$/.test(specifier))return next(specifier+'.ts',ctx);return next(specifier,ctx);}});
const {accountRequest}=await import('../lib/customer-account.ts');
const {orderRequest}=await import('../lib/customer-orders.ts');
const {boundedText,securityHeaders,allow}=await import('../lib/security.ts');
const base='https://fixture.example.test';
const codes=new Map();
globalThis.fetch=async (url,options)=>{
  assert.equal(String(url),'https://api.resend.com/emails'); // mocked; no external traffic
  const p=JSON.parse(options.body);codes.set(p.to[0],p.text.match(/\d{6}/)[0]);return new Response('{}',{status:200});
};
const req=(path,fields,cookie='',origin=base,ip='192.0.2.10')=>new Request(base+path,{method:fields===undefined?'GET':'POST',headers:{'Origin':origin,'cf-connecting-ip':ip,...(cookie?{Cookie:cookie}:{}),...(fields!==undefined?{'content-type':'application/x-www-form-urlencoded'}:{})},...(fields!==undefined?{body:new URLSearchParams(fields)}:{})});
const account=(action,fields,cookie,origin,ip)=>accountRequest(req('/api/account/'+action, fields,cookie,origin,ip),action);
const password='Only-Local-Fixture!123';
async function register(email,ip){
  const c=await (await account('captcha',undefined,'',base,ip)).json();
  const [,a,b]=c.question.match(/(\d+) \+ (\d+)/);
  const fields={email,password,captcha:c.id,captchaAnswer:String(+a+ +b),privacyAccepted:'yes'};
  const r=await account('register',fields,'',base,ip);assert.equal(r.status,200);const payload=await r.json();assert.equal(payload.testCode,undefined);
  const wrong=await account('verify',{challenge:payload.challenge,code:codes.get(email)==='000000'?'111111':'000000'},'',base,ip);assert.equal(wrong.status,400);
  const verify=await account('verify',{challenge:payload.challenge,code:codes.get(email)},'',base,ip);assert.equal(verify.status,303);
  const header=verify.headers.get('set-cookie');assert.match(header,/HttpOnly/);assert.match(header,/Secure/);assert.match(header,/SameSite=Lax/);
  const replay=await account('verify',{challenge:payload.challenge,code:codes.get(email)},'',base,ip);assert.equal(replay.status,400);
  return header.split(';')[0];
}
test('registration, verified email, hashed password, sessions, cross-origin rejection and isolated admin',async()=>{
  const customer=await register('client@example.test','192.0.2.10');
  const manager=await register('manager@example.test','192.0.2.11');
  const other=await register('other@example.test','192.0.2.12');
  const stored=db.prepare("SELECT password_hash FROM customer_accounts WHERE subject=?").get('client@example.test').password_hash;assert.match(stored,/^[a-f0-9]{32}:[a-f0-9]{64}$/);assert.notEqual(stored,password);
  assert.equal((await account('login',{email:'client@example.test',password:'incorrect'},'',base,'192.0.2.10')).status,401);
  assert.equal((await account('login',{email:'client@example.test',password},'',base,'192.0.2.10')).status,303);
  assert.equal((await account('logout',{},customer,'https://evil.example.test')).status,403);
  const userStatus=await(await account('status',undefined,customer)).json();assert.equal(userStatus.account.manager,false);
  const managerStatus=await(await account('status',undefined,manager)).json();assert.equal(managerStatus.account.manager,true);
  const id=crypto.randomUUID();
  const fields={id,service:'consultations',topic:'Test',details:'Fixture only'};
  assert.equal((await orderRequest(req('/api/orders',fields,''))).status,401);
  assert.equal((await orderRequest(req('/api/orders',fields,customer,'https://evil.example.test'))).status,403);
  assert.equal((await orderRequest(req('/api/orders',fields,customer))).status,201);
  assert.equal((await orderRequest(req('/api/orders/'+id,undefined,other),id)).status,404);
  assert.equal((await orderRequest(req('/api/orders?view=manager',undefined,customer))).status,403);
  assert.equal((await orderRequest(req('/api/orders/'+id,{status:'completed'},customer),id)).status,403);
  assert.equal((await orderRequest(req('/api/orders/'+id+'?view=manager',{status:'completed'},manager),id)).status,200);
  assert.equal((await orderRequest(req('/api/orders/'+id+'?view=manager',{message:'Test response'},manager),id)).status,201);
  const order=await(await orderRequest(req('/api/orders/'+id,undefined,customer),id)).json();assert.equal(order.order.status,'completed');assert.equal(order.messages[0].sender,'manager');
  assert.equal((await account('logout',{},customer)).status,204);
  assert.equal((await(await account('status',undefined,customer)).json()).account,null);
});
test('limits and security headers',async()=>{
  const limit=4;
  for(let i=0;i<limit;i++)assert.equal(await allow('fixture',limit),true);
  assert.equal(await allow('fixture',limit),false);
  assert.equal(await boundedText(new Request(base,{method:'POST',body:'abc'}),3),'abc');
  await assert.rejects(boundedText(new Request(base,{method:'POST',body:'тест'}),4));
  const result=securityHeaders(new Response('ok'),new Request(base+'/account.html'));
  assert.equal(result.headers.get('cache-control'),'private, no-store');assert.equal(result.headers.get('x-frame-options'),'DENY');assert.match(result.headers.get('content-security-policy'),/script-src 'self'/);assert.match(result.headers.get('strict-transport-security'),/max-age/);
});
