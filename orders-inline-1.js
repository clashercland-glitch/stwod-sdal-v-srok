import { showProfileLink } from './profile-ui.js';
demoFetch('/api/account/status').then(response => response.ok ? response.json() : null).then(data => {
  if (data?.account) showProfileLink(document.querySelector('#orders-profile'), data.account);
}).catch(() => {});
const params = new URLSearchParams(location.search);
const orderId = params.get('id');
const manager = params.get('view') === 'manager';
const mode = manager ? '?view=manager' : '';
const list = document.querySelector('#order-list');
const listStatus = document.querySelector('#list-status');
const heading = document.querySelector('#dialog-heading');
const metadata = document.querySelector('#metadata');
const messages = document.querySelector('#messages');
const reply = document.querySelector('#reply');
const notice = document.querySelector('#notice');
const dateFormat = new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'});
const serviceNames = {coursework:'Курсовые работы',thesis:'Дипломные работы и ВКР',tests:'Контрольные и самостоятельные',
 essays:'Рефераты, доклады и эссе',practical:'Отчёты по практике',lab:'Практические и лабораторные',
 calculations:'Решение задач и расчёты',cad:'Чертежи и схемы',presentations:'Презентации к защите',
 consultations:'Консультации и защита',spreadsheets:'Таблицы и расчёты в Excel',other:'Другая работа'};
const serviceName = service => serviceNames[service] || 'Работа';
let orderPath = '';
let messageVersion = '';
let loadingMessages = false;
let listVersion = '';
let allOrders=[];
const statuses={new:'Новая',in_progress:'В работе',completed:'Завершена',cancelled:'Отменена'};
const search=document.querySelector('#order-search'), filter=document.querySelector('#order-filter');
const statusForm=document.querySelector('#manager-status'), statusValue=document.querySelector('#status-value');
search.addEventListener('input',renderList); filter.addEventListener('change',renderList);
statusForm.addEventListener('submit',async e=>{
  e.preventDefault(); const btn=statusForm.querySelector('button');btn.disabled=true;
  try {await api(orderPath,{method:'POST',body:new URLSearchParams({status:statusValue.value})}); notice.textContent='Статус сохранён.'; await loadDialog(); await loadList();}
  catch(error){notice.textContent=error.message;}finally{btn.disabled=false;}
});


async function api(path, options) {
  const response = await demoFetch(path, options);
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), {status:response.status});
  return data;
}

async function loadList() {
  const {orders} = await api('/api/orders' + mode);
  const version = JSON.stringify(orders);
  if (version === listVersion) return;
  listVersion = version; allOrders=orders;
  document.querySelector('#order-tools').hidden=false;
  renderList();
}
function renderList(){
  const term=search.value.trim().toLocaleLowerCase('ru');
  const orders=allOrders.filter(o=>(!term||(o.topic+' '+serviceName(o.service)).toLocaleLowerCase('ru').includes(term))&&(!filter.value||o.status===filter.value));
  document.querySelector('#order-count').textContent='Показано '+orders.length+' из '+allOrders.length;
  const items = orders.map(order => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = 'orders.html?id=' + encodeURIComponent(order.id) + (manager ? '&view=manager' : '');
    link.textContent = order.topic;
    if (order.id === orderId) link.setAttribute('aria-current', 'page');
    const kind = document.createElement('small');
    kind.textContent = serviceName(order.service)+' · '+(statuses[order.status]||'Новая');
    link.append(kind);
    item.append(link);
    return item;
  });
  list.replaceChildren(...items);
  listStatus.textContent = orders.length ? '' : 'Заказов пока нет.';
}

function bubble(text, sender, timestamp, isRequest = false) {
  const node = document.createElement('div');
  node.className = 'bubble' + ((sender === 'manager') === manager ? ' own' : '');
  const label = document.createElement('strong');
  label.textContent = isRequest ? 'Заявка клиента' : sender === 'manager' ? 'Менеджер' : 'Клиент';
  const time = document.createElement('time');
  time.dateTime = new Date(timestamp).toISOString();
  time.textContent = dateFormat.format(timestamp);
  node.append(label, document.createTextNode(text), time);
  return node;
}

async function loadDialog() {
  if (!orderPath || loadingMessages) return;
  loadingMessages = true;
  try {
    const data = await api(orderPath);
    const order = data.order;
    heading.textContent = order.topic;
    if(manager){statusForm.hidden=false; if(!statusForm.contains(document.activeElement))statusValue.value=order.status||'new';}
    metadata.textContent = (statuses[order.status]||'Новая')+' · '+serviceName(order.service) + (order.deadline ? ' · Срок: ' + order.deadline.split('-').reverse().join('.') : '');
    const version = JSON.stringify(data.messages.map(message => message.id));
    if (messageVersion !== version) {
      const stickToBottom = messages.hidden || messages.scrollHeight - messages.scrollTop - messages.clientHeight < 56;
      messages.replaceChildren(
        bubble(order.details,'customer',order.created_at,true),
        ...data.messages.map(message => bubble(message.body,message.sender,message.created_at))
      );
      messageVersion = version;
      messages.hidden = false;
      if (stickToBottom) messages.scrollTop = messages.scrollHeight;
    }
    reply.hidden = false;
  } finally {
    loadingMessages = false;
  }
}

async function init() {
  if (manager) {
    document.querySelector('#orders-heading').textContent = 'Заявки клиентов';
    document.title = 'Заявки клиентов — Сдал в срок';
  }
  await loadList();
  document.querySelector('#new-order').hidden = manager;
  if (orderId) {
    orderPath = '/api/orders/' + encodeURIComponent(orderId) + mode;
    await loadDialog();
  }
  setInterval(async () => {
    if (document.hidden) return;
    try {
      if (orderPath) await loadDialog();
      await loadList();
    } catch (error) {
      notice.textContent = error.message || 'Переписка недоступна.';
    }
  }, 8000);
}

reply.addEventListener('submit', async event => {
  event.preventDefault();
  const button = reply.querySelector('button');
  const input = reply.elements.message;
  const sentValue = input.value;
  button.disabled = true;
  notice.textContent = '';
  try {
    await api(orderPath,{method:'POST',body:new URLSearchParams({message:sentValue})});
    if (input.value === sentValue) input.value = '';
    if (messages.lastElementChild) messages.lastElementChild.scrollIntoView({block:'nearest'});
    await loadDialog();
  } catch (error) {
    notice.textContent = error.message || 'Не удалось отправить сообщение.';
  } finally {
    button.disabled = false;
  }
});

init().catch(error => {
  listStatus.textContent = error.message || 'Не удалось загрузить заказы.';
  document.querySelector('#login').hidden = error.status !== 401;
});
