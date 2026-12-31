/* Local, fictional demo. No network access, actual identities, passwords, or payments. */
(function(root){
  const key='stwod-sdal-demo-v1';
  const sampleId='00000000-0000-4000-8000-000000000001';
  const makeState=()=>({role:null,accounts:{client:{displayName:'Демо-клиент'},manager:{displayName:'Демо-менеджер'}},challenge:null,orders:[{id:sampleId,owner:'client',service:'consultations',topic:'Демонстрационная проверка оформления',deadline:null,details:'Вымышленная заявка: проверить структуру отчёта.',created_at:Date.now(),status:'new',messages:[]}]});
  function createDemoApi(storage,base){
    let state;
    try{state=JSON.parse(storage.getItem(key))||makeState();}catch{state=makeState();}
    function save(){storage.setItem(key,JSON.stringify(state));}
    function result(data,status=200){return {ok:status>=200&&status<300,status,redirected:false,json:async()=>data}}
    function success(role){state.role=role;save();return {ok:true,status:200,redirected:true,url:new URL('account.html?view=cabinet',base).href,json:async()=>({ok:true})}}
    const error=(message,status=400)=>result({error:message},status);
    async function demoFetch(path,options={}){
      const url=new URL(path,base), p=url.pathname.split('/').filter(Boolean), api=p.indexOf('api'), parts=p.slice(api+1);
      const fields=new URLSearchParams(options.body), write=(options.method||'GET').toUpperCase()==='POST';
      if(api<0)return error('Демо не отправляет сетевые запросы.',403);
      if(parts[0]==='account'){
        const action=parts[1],role=state.role, account=role?state.accounts[role]:null;
        if(action==='status'&&!write)return result({emailEnabled:true,passwordAllowed:true,vkEnabled:false,localTest:true,account:account?{email:role==='manager'?'Демо-менеджер':'Демо-клиент',manager:role==='manager',displayName:account.displayName,avatar:null}:null});
        if(action==='captcha'&&!write){state.challenge={id:crypto.randomUUID(),answer:9,role:null,code:null,attempts:0};save();return result({id:state.challenge.id,question:'4 + 5 = ?'});}
        if(action==='register'&&write){
          const selected=fields.get('email'), c=state.challenge;
          if(!['client','manager'].includes(selected)||fields.get('password')!=='STWOD-DEMO-ONLY'||fields.get('privacyAccepted')!=='yes'||!c||c.id!==fields.get('captcha')||fields.get('captchaAnswer')!=='9')return error('Проверьте выбранную роль, ответ на пример и согласие.');
          c.role=selected;c.code=String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);save();return result({challenge:c.id,testCode:c.code});
        }
        if(action==='verify'&&write){let c=state.challenge;if(!c||!c.role||!c.code||c.id!==fields.get('challenge')||c.attempts>=5)return error('Демо-код истёк. Запросите новый.');c.attempts++;if(fields.get('code')!==c.code){save();return error('Неверный демо-код.');}const selected=c.role;state.challenge=null;return success(selected);}
        if(action==='login'&&write){const selected=fields.get('email');if(!['client','manager'].includes(selected)||fields.get('password')!=='STWOD-DEMO-ONLY')return error('Используйте только демо-роль и демо-пароль.',401);return success(selected);}
        if(action==='logout'&&write){state.role=null;state.challenge=null;save();return result({ok:true},204);}
        if(action==='profile'&&write){if(!account)return error('Войдите в демо.',401);let data;try{data=JSON.parse(options.body);}catch{return error('Некорректный профиль.');}if(!['Демо-клиент','Демо-менеджер','Тестовый клиент','Тестовый менеджер'].includes(data.displayName))return error('Используйте только вымышленное имя: Демо-клиент или Демо-менеджер.');account.displayName=data.displayName;save();return result({ok:true,displayName:account.displayName});}
        return error('Этот способ входа отключён в демо.',404);
      }
      if(parts[0]==='orders'){
        if(!state.role)return error('Войдите в демо.',401);
        const manager=url.searchParams.get('view')==='manager', id=parts[1], role=state.role;
        if(manager&&role!=='manager')return error('Нет доступа.',403);
        if(!id&&!write)return result({orders:state.orders.filter(o=>manager||o.owner===role).map(({messages,owner,...o})=>o)});
        const order=id&&state.orders.find(o=>o.id===id&&(manager||o.owner===role));
        if(id&&!order)return error('Заказ не найден.',404);
        if(id&&!write){const {messages,owner,...data}=order;return result({order:data,messages});}
        if(id&&write){if(fields.has('status')){const status=fields.get('status');if(!manager||role!=='manager')return error('Нет доступа.',403);if(!['new','in_progress','completed','cancelled'].includes(status))return error('Неверный статус.');order.status=status;save();return result({ok:true,status});}const msg=(fields.get('message')||'').trim();if(!msg||msg.length>4000)return error('Введите сообщение до 4000 символов.');order.messages.push({id:Date.now()+Math.random(),sender:manager?'manager':'customer',body:msg,created_at:Date.now()});save();return result({ok:true},201);}
        if(manager)return error('Создайте тестовую заявку из клиентского кабинета.',403);
        const topic=(fields.get('topic')||'').trim(), details=(fields.get('details')||'').trim(), orderId=fields.get('id');
        if(!topic||topic.length>150||!details||details.length>4000||!orderId)return error('Заполните тему и описание вымышленной заявки.');
        if(state.orders.length>=30)return error('Лимит демо-заявок достигнут.');
        if(!state.orders.some(o=>o.id===orderId))state.orders.unshift({id:orderId,owner:role,service:fields.get('service'),topic,deadline:fields.get('deadline')||null,details,created_at:Date.now(),status:'new',messages:[]});
        save();return result({id:orderId},201);
      }
      return error('Внешние сервисы отключены.',403);
    }
    return {fetch:demoFetch,reset(){storage.removeItem(key);state=makeState();save();}};
  }
  root.createDemoApi=createDemoApi;
  if(typeof window!=='undefined'&&window.sessionStorage){const demo=createDemoApi(window.sessionStorage,window.location.href);root.demoFetch=demo.fetch;root.resetDemo=demo.reset;}
})(globalThis);
