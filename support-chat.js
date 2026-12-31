(() => {
  const host = document.createElement('div');
  host.className = 'support-widget';
  host.innerHTML = `
  <button class="support-launch" type="button" aria-label="Чат поддержки" aria-expanded="false" aria-controls="support-chat"><span class="support-launch-icon" aria-hidden="true"><span></span></span></button>
  <section class="support-panel" id="support-chat" aria-labelledby="support-chat-title" hidden>
  <div class="support-heading"><h2 id="support-chat-title">Поддержка «Сдал в срок»</h2><button type="button" class="support-close" aria-label="Закрыть чат">×</button></div>
  <div class="support-transcript" role="log" aria-label="Переписка с помощником" tabindex="0">
  <p class="support-message">Здравствуйте! Я демонстрационный помощник. Спросите про заказ, оплату, сроки или правки.</p>
  </div>
  <div class="support-topics">
  <button type="button" data-topic="price">Цена и сроки</button>
  <button type="button" data-topic="order">Как заказать</button>
  <button type="button" data-topic="payment">Оплата</button>
  <button type="button" data-topic="changes">Правки</button>
  </div>
  <form class="support-form">
  <label class="support-sr-only" for="support-question">Сообщение в поддержку</label>
  <input id="support-question" name="question" maxlength="500" placeholder="Например, сколько стоит курсовая?" required>
  <button type="submit">Отправить</button>
  </form>
  
  <div class="support-links">
  
  
  </div>
  </section>`;
  document.body.append(host);
  const launch = host.querySelector('.support-launch');
  const panel = host.querySelector('.support-panel');
  const transcript = host.querySelector('.support-transcript');
  const form = host.querySelector('.support-form');
  const questionInput = form.elements.question;
  const close = host.querySelector('.support-close');
  const replies = {
   price: 'Цена и срок зависят от задания. В демо можно выбрать услугу и заполнить пример заявки.',
   order: 'Заполните форму «Оставить заявку» на главной. Укажите вид работы, тему, требования без реальных данных.',
   payment: 'В демо платежи отключены. Рабочая версия предусматривает согласование и выставление счёта.',
   changes: 'Правки в рамках исходного задания до первой передачи преподавателю входят в стоимость. Дополнительные работы согласуем отдельно.',
   refund: 'В демо никаких оплат и возвратов нет. Статус заказа можно изменить в кабинете менеджера.',
   account: 'Выберите демо-роль в кабинете. Регистрация показывает локальный проверочный код; реальные письма не отправляются.',
   services: 'Демо показывает консультации, проверку чертежей, расчётов и оформления. Полный список — в разделе «Услуги».'
  };
  const topics = [
   ['refund', /возврат|вернут|отмен/],
   ['manager', /менеджер|оператор|живой|человек|связать|статус|где.{0,16}заказ|номер заказа/],
   ['account', /аккаунт|регистрац|зарегистр|войти|парол|код.*почт/],
   ['price', /цен[аыуе]|стоим|стоит|срок|сколько|успее|быстро/],
   ['payment', /оплат|robokassa|робокасс|предоплат|чек|сч[её]т/],
   ['changes', /правк|корректир|дораб|доработ|гаранти/],
   ['order', /оформ|заказ|заявк|методич|прикреп|вложен/],
   ['services', /услуг|курсов|диплом|чертеж|лаборатор|практик/]
  ];
  function appendMessage(message, fromVisitor = false) {
    const bubble = document.createElement('p');
    bubble.className = 'support-message' + (fromVisitor ? ' support-message-visitor' : '');
    bubble.textContent = message;
    transcript.append(bubble);
    transcript.scrollTop = transcript.scrollHeight;
  }
  function reply(question, topic) {
    appendMessage(question, true);
    const replyText = replies[topic] || 'В демо можно открыть раздел «Мои заказы» и проверить диалог с менеджером.';
    appendMessage(replyText);
  }
  function setOpen(open) {
    panel.hidden = !open;
    launch.setAttribute('aria-expanded', String(open));
    if (open) close.focus();
    else launch.focus();
  }
  let drag;
  let position;
  let suppressClick = false;
  function moveLauncher(x, y) {
    const margin = 12;
    const gap = 10;
    const size = host.offsetWidth;
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    x = clamp(x, margin, width - size - margin);
    y = clamp(y, margin, height - size - margin);
    const roomAbove = y - gap - margin;
    const roomBelow = height - y - size - gap - margin;
    const opensBelow = roomBelow > roomAbove;
    const panelWidth = Math.min(360, width - 2 * margin);
    const panelLeft = clamp(x + size - panelWidth, margin, width - panelWidth - margin);
    position = { x, y };
    host.classList.add('is-positioned');
    host.classList.toggle('opens-below', opensBelow);
    host.style.setProperty('--chat-x', x + 'px');
    host.style.setProperty('--chat-y', y + 'px');
    host.style.setProperty('--panel-offset', (panelLeft - x) + 'px');
    host.style.setProperty('--panel-space', Math.max(0, opensBelow ? roomBelow : roomAbove) + 'px');
  }
  launch.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    const bounds = host.getBoundingClientRect();
    suppressClick = false;
    drag = { id:event.pointerId, x:event.clientX, y:event.clientY, left:bounds.left, top:bounds.top };
    launch.setPointerCapture(event.pointerId);
  });
  launch.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!suppressClick && Math.hypot(dx, dy) < 6) return;
    suppressClick = true;
    host.classList.add('is-dragging');
    moveLauncher(drag.left + dx, drag.top + dy);
  });
  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    host.classList.remove('is-dragging');
  }
  launch.addEventListener('pointerup', endDrag);
  launch.addEventListener('pointercancel', endDrag);
  launch.addEventListener('lostpointercapture', endDrag);
  window.addEventListener('resize', () => {
    if (position) moveLauncher(position.x, position.y);
  });
  launch.addEventListener('click', event => {
    if (suppressClick && event.detail > 0) {
      suppressClick = false;
      return;
    }
    setOpen(panel.hidden);
  });
  document.querySelectorAll('[data-open-support]').forEach(button => {
    button.setAttribute('aria-controls', 'support-chat');
    button.addEventListener('click', () => setOpen(true));
  });
  close.addEventListener('click', () => setOpen(false));
  panel.addEventListener('keydown', event => {
   if (event.key === 'Escape') setOpen(false);
  });
  host.querySelectorAll('[data-topic]').forEach(button => {
    button.addEventListener('click', () => reply(button.textContent.trim(), button.dataset.topic));
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const question = questionInput.value.trim();
    if (!question) return;
    const normalized = question.toLowerCase().replaceAll('ё', 'е');
    reply(question, topics.find(([, pattern]) => pattern.test(normalized))?.[0]);
    form.reset();
    questionInput.focus();
  });
})();
