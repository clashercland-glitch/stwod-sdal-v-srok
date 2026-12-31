import { env } from 'cloudflare:workers';
import { allow, boundedText, localOrigin } from './security';
import { currentCustomer } from './customer-account';

const services = new Set(['coursework', 'thesis', 'tests', 'essays', 'practical', 'lab',
  'calculations', 'cad', 'presentations', 'consultations', 'spreadsheets', 'other']);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function orderRequest(request: Request, id?: string) {
  const db = env.DB;
  if (!db) return json({ error: 'Хранилище заказов недоступно.' }, 503);
  const url = new URL(request.url);
  const write = request.method === 'POST';
  if (write && ((!localOrigin(url) && url.protocol !== 'https:') || request.headers.get('origin') !== url.origin)) {
    return json({ error: 'Отправьте запрос с сайта.' }, 403);
  }
  const customer = await currentCustomer(request);
  if (!customer) return json({ error: 'Войдите, чтобы открыть заказы.' }, 401);
  const managerView = url.searchParams.get('view') === 'manager';
  if (managerView && !customer.manager) return json({ error: 'Нет доступа.' }, 403);
  const orderFields = 'id, service, topic, deadline, details, created_at, status';

  if (!id && !write) {
    const listing = managerView
      ? db.prepare('SELECT id, service, topic, deadline, created_at, status FROM customer_orders ORDER BY created_at DESC LIMIT 100')
      : db.prepare('SELECT id, service, topic, deadline, created_at, status FROM customer_orders WHERE account_id=? ORDER BY created_at DESC LIMIT 100')
          .bind(customer.id);
    return json({ orders: (await listing.all()).results });
  }

  const order = id && uuid.test(id) ? await db.prepare(
    'SELECT ' + orderFields + ' FROM customer_orders WHERE id=? AND (account_id=? OR ?=1)'
  ).bind(id, customer.id, managerView ? 1 : 0).first() : null;
  if (id && !order) return json({ error: 'Заказ не найден.' }, 404);

  if (!write) {
    const messages = await db.prepare(
      'SELECT id,sender,body,created_at FROM (SELECT id,sender,body,created_at FROM customer_order_messages WHERE order_id=? ORDER BY id DESC LIMIT 200) ORDER BY id'
    ).bind(id).all();
    return json({ order, messages: messages.results });
  }

  if (!await allow('order-write:'+customer.id,30,60000)) return json({error:'Слишком много запросов. Повторите через минуту.'},429);
  if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return json({error:'Неверный формат запроса.'},415);
  let raw:string; try {raw=await boundedText(request, 20000);} catch {return json({error:'Слишком длинное сообщение.'},413);}
  const fields = new URLSearchParams(raw);
  if (id) {
    const status=fields.get('status');
    if (status !== null) {
      if (!managerView || !customer.manager) return json({error:'Нет доступа.'},403);
      if (!['new','in_progress','completed','cancelled'].includes(status)) return json({error:'Неверный статус.'},400);
      await db.prepare('UPDATE customer_orders SET status=? WHERE id=?').bind(status,id).run();
      return json({ok:true,status});
    }
    const message = (fields.get('message') || '').trim();
    if (!message || message.length > 4000) return json({ error: 'Введите сообщение длиной до 4000 символов.' }, 400);
    await db.prepare('INSERT INTO customer_order_messages(order_id,sender,body,created_at) VALUES (?,?,?,?)')
      .bind(id, managerView ? 'manager' : 'customer', message, Date.now()).run();
    return json({ ok: true }, 201);
  }

  if (managerView) return json({error:'Создайте заявку в клиентском кабинете.'},403);
  if (!await allow('order-new:'+customer.id,10)) return json({error:'Слишком много заявок. Попробуйте позже.'},429);
  const orderId = fields.get('id') || '';
  const service = fields.get('service') || '';
  const topic = (fields.get('topic') || '').trim();
  const details = (fields.get('details') || '').trim();
  const deadline = fields.get('deadline') || '';
  const parsedDeadline = /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? new Date(deadline + 'T00:00:00Z') : null;
  const validDeadline = !deadline || (parsedDeadline && Number.isFinite(parsedDeadline.valueOf()) &&
    parsedDeadline.toISOString().slice(0, 10) === deadline);
  if (!uuid.test(orderId) || !services.has(service) || !topic || topic.length > 150 ||
      !details || details.length > 4000 || !validDeadline) {
    return json({ error: 'Проверьте вид работы, тему, срок и описание.' }, 400);
  }
  await db.prepare(
    'INSERT INTO customer_orders(id,account_id,service,topic,deadline,details,created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING'
  ).bind(orderId, customer.id, service, topic, deadline || null, details, Date.now()).run();
  const saved = await db.prepare('SELECT id FROM customer_orders WHERE id=? AND account_id=?').bind(orderId, customer.id).first();
  return saved ? json({ id: orderId }, 201) : json({ error: 'Не удалось сохранить заявку.' }, 409);
}
