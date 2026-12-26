// Only launched from TestPOSQA with a short-lived, guarded loopback server.
const assert = require('node:assert/strict');
module.exports = async ({win, evaluate, delay}) => {
  const {AXON_LIVE_URL:url, AXON_LIVE_USER:user, AXON_LIVE_PASS:password,
    AXON_LIVE_CID:cid} = process.env;
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(user, /^QA[a-f0-9]{8}$/);
  const errors = [];
  const wc = win.webContents;
  wc.session.webRequest.onCompleted({urls:[url+'/*']}, info => {
    if (info.statusCode >= 400) errors.push([new URL(info.url).pathname,info.statusCode]);
  });
  const run = (fn,...args) => evaluate('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const until = async (fn,...args) => {
    for (let i=0;i<60;i++) { if(await run(fn,...args)) return; await delay(100); }
    throw Error('Timeout '+fn.toString()+' '+args[0]+' '+JSON.stringify(errors));
  };
  const click = async selector => {
    await until(s => Boolean(document.querySelector(s)), selector);
    await run(s=>document.querySelector(s).click(),selector);
  };
  const input = async (selector,value) => {
    await until(s=>Boolean(document.querySelector(s)),selector);
    await run((s,v)=>{
      const el=document.querySelector(s);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);
      el.dispatchEvent(new Event('input',{bubbles:true}));
    },selector,value);
  };
  const tab = id => '[data-tab="'+id+'"]';
  const open = async id => {
    await run(id=>window.dispatchEvent(new CustomEvent('open-app-tab',{detail:{id}})),id);
    await until(s=>!!document.querySelector(s),tab(id));
  };
  const close = async id => {
    await run(s=>document.querySelector(s).parentElement.querySelector('button').click(),tab(id));
    await until(s=>!document.querySelector(s),tab(id));
  };
  await run(cid=>sessionStorage.setItem('matri-account-statement-v1', JSON.stringify({selectedCustomerId:cid})),cid);
  await input('form input:not([type=password])',user);
  await input('#login-password',password);
  await evaluate("document.querySelector('form').requestSubmit()");
  await until(()=>Boolean(document.querySelector('[data-module="item-add"]')));
  console.log('PASS live login');
  win.setSize(1024,700);
  const themeButton = '[title^="التبديل إلى الثيم"]';
  const originalTheme = await run(s => document.querySelector(s).title,themeButton);
  await click(themeButton);
  await until((s,t)=>document.querySelector(s).title!==t,themeButton,originalTheme);
  await open('account-statement');
  await until(()=>{
    const cards = document.querySelector('[aria-label="ملخص حساب الزبون"]')?.children;
    return cards?.length === 4 && [
      ['الرصيد السابق','100,000'],
      ['إجمالي المشتريات بعد التعديل والإلغاء','40,000'],
      ['إجمالي المبالغ المدفوعة','90,000'],
      ['المبلغ المتبقي بذمة الزبون','50,000'],
    ].every(([label,amount],i)=>cards[i].innerText.includes(label) && cards[i].innerText.includes(amount))
      && document.body.innerText.includes('80,000')
      && !document.body.innerText.includes('صافي الافتتاح والتسويات والإلغاء');
  });
  for(const [label,value] of [['عرض الفاتورة','60,000'],['عرض السند','30,000']]) {
    await click('button[title="'+label+'"]');
    await until(v=>document.querySelector('dialog[open]')?.innerText.includes(v),value);
    await click('dialog[open] button');
  }
  await run(()=>{
    const filter=document.querySelector('select[aria-label="نوع الحركة"]');
    filter.value='payment';filter.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await until(()=>document.querySelectorAll('main tbody tr').length===1 && document.body.innerText.includes('50,000'));
  await click(themeButton);
  await until((s,t)=>document.querySelector(s).title===t,themeButton,originalTheme);
  await close('account-statement');
  win.setSize(1280,720);
  console.log('PASS statement');
  await click('[data-module="item-add"]');
  const draft='#item-add-form [name=name]';
  await input(draft,'تمر '+user);
  const lookup = async (label,id,expected) => {
    await click('button[aria-label="'+label+'"]');
    await until(s=>!!document.querySelector(s),tab(id));
    const field='main form:not(#item-add-form) input:not([type=checkbox]):not([type=hidden])';
    await input(field,'واجهة '+user);
    await run(s=>document.querySelector(s).form.requestSubmit(),field);
    await until(s=>!document.querySelector(s),tab(id));
    await until((s,text)=>document.querySelector(s)?.innerText.includes(text),'#item-add-form','واجهة '+user);
    if(expected) assert.equal(await run(s=>document.querySelector(s)?.value,draft),'تمر '+user);
    console.log('PASS lookup',id);
  };
  await lookup('إضافة صنف جديد','categories',true);
  await lookup('إضافة مورد جديد','suppliers',true);
  await lookup('إضافة مخزن جديد','warehouse',true);
  await run(()=>document.querySelectorAll('#item-add-form nav button')[1].click());
  await lookup('إضافة وحدة جديدة','units',false);
  await close('item-add');
  for(const id of ['pos','sales','item','warehouse','warehouse-count','customers','receipt-voucher','receipt-vouchers-list',
    'profit-report','sales-report','dept-report','cashbox-report','users','settings','suppliers','categories','units']){
    await open(id);
    await delay(520);
    if(id==='pos'){
      await click('[title^="الزبون:"]');
      const field='input[placeholder*="واضغط Enter للحفظ"]';
      await input(field,'واجهة '+user);
      await run(s=>document.querySelector(s).dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})),field);
      await until(n=>Array.from(document.querySelectorAll('[title^="الزبون:"]')).some(el=>el.title.includes(n)), 'واجهة '+user);
      console.log('PASS quick POS customer');
    }
    assert.ok(await run(()=>document.querySelector('main')?.innerText.length>15 && !document.body.innerText.includes('جاري العمل على تجهيز')),id);
    await close(id);
    console.log('PASS render',id);
  }
  // Simulate an interrupted save without disabling the SQL Server service.
  await click('[data-module="item-add"]');
  await input(draft,'مسودة '+user);
  await click('button[aria-label="إضافة صنف جديد"]');
  const field='main form:not(#item-add-form) input:not([type=checkbox]):not([type=hidden])';
  await input(field,'اتصال '+user);
  await run(s=>{
    const send=window.fetch;
    let offline=true;
    window.fetch=async (...args)=>{
      if(args[1]?.method==='POST'&&args[0].endsWith('/categories')){
        if(offline){ offline=false;window.simulatedOffline=true;throw new TypeError('offline'); }
        window.fetch=send;
        await new Promise(resolve=>setTimeout(resolve,450));
      }
      return send(...args);
    };
    document.querySelector(s).form.requestSubmit();
  },field);
  await until(()=>window.simulatedOffline && document.body.innerText.includes('تعذر الاتصال'));
  assert.equal(await run(s=>document.querySelector(s).value,field),'اتصال '+user);
  await run(s=>document.querySelector(s).form.requestSubmit(),field);
  await until(s=>!document.querySelector(s),tab('categories'));
  assert.equal(await run(s=>document.querySelector(s)?.value,draft),'مسودة '+user);
  await close('item-add');
  console.log('PASS offline draft and delayed retry');
  await click('button[title="تغيير كلمة المرور"]');
  await until(()=>!!document.querySelector('dialog[open] input[name=current]'));
  await run(()=>document.querySelector('dialog[open]').close());
  await click('button[title="تسجيل الخروج"]');
  await until(()=>!!document.querySelector('#login-password'));
  await input('form input:not([type=password])',user+'desk');
  await input('#login-password',password);
  await evaluate("document.querySelector('form').requestSubmit()");
  await until(()=>!!document.querySelector('[data-module="item-add"]'));
  assert.equal(await run(()=>!!document.querySelector('[data-module="users"],[data-module="settings"],[data-module="categories"]')),false);
  await click('[data-module="item-add"]');
  await until(s=>!!document.querySelector(s),draft);
  assert.equal(await run(()=>!!document.querySelector('button[aria-label="إضافة صنف جديد"],button[aria-label="إضافة مورد جديد"]')),false);
  await close('item-add');
  await open('pos');
  await click('[title^="الزبون:"]');
  await until(()=>!!document.querySelector('input[placeholder="ابحث باسم الزبون أو هاتفه"]'));
  assert.equal(await run(()=>document.body.innerText.includes('إضافة زبون سريع')),false);
  await run(()=>document.querySelector('input[placeholder="ابحث باسم الزبون أو هاتفه"]').closest('.fixed').click());
  await close('pos');
  await click('button[title="تسجيل الخروج"]');
  await until(()=>!!document.querySelector('#login-password'));
  console.log('PASS restricted navigation and customer creation');
  assert.deepEqual(errors,[]);
  console.log('PASS live logout');
};
