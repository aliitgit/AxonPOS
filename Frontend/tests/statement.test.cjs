const test = require('node:test');
const assert = require('node:assert/strict');
const data = [
  {id:'ldg-8',date:'2026-01-01',type:'opening',delta:100000},
  {id:'ldg-10',date:'2026-01-03',type:'payment',delta:-30000,paidAmount:30000},
  {id:'ldg-9',date:'2026-01-03',type:'invoice_cash',delta:-20000,invoiceTotal:40000,paidAmount:60000},
  {id:'ldg-11',date:'2026-01-04',type:'opening_adjustment',delta:30000},
];
test('prior, gross payments, date and type filters preserve the period balance', async () => {
  const {statementPeriod} = await import('../src/pages/customer/statement.js');
  const p = statementPeriod(data,'2026-01-02','2026-01-03','payment');
  assert.deepEqual([p.openingBalance,p.sales,p.paymentsTotal,p.totalBalance,p.rows.length,p.rows[0].previousAmount],
    [100000,40000,90000,50000,1,80000]);
  assert.equal(statementPeriod(data,'2026-01-02','2026-01-02').totalBalance,100000);
  assert.equal(statementPeriod(data,'2026-01-03','').adjustments,30000);
});
test('cash, fractions and credits are distinct from adjustment entries', async () => {
  const {statementPeriod,balanceLabel} = await import('../src/pages/customer/statement.js');
  const row = {id:'ldg-1',date:'2026-01-01',type:'invoice_cash',delta:0,paidAmount:100,invoiceTotal:100};
  const p=statementPeriod([row,...[0.1,0.2,-0.3001].map(delta=>({...row,delta,type:'opening_adjustment'}))]);
  assert.equal(p.totalBalance,-0.0001);
  assert.equal(p.paymentsTotal,100);
  assert.equal(balanceLabel(p.totalBalance),'لصالح الزبون');
  assert.equal(balanceLabel(0),'الحساب مسدد');
});

test('unpaid credit sale does not subtract a payment when paidAmount is omitted', async () => {
  const {statementPeriod} = await import('../src/pages/customer/statement.js');
  const p = statementPeriod([
    {id:'ldg-1',date:'2026-01-01',type:'invoice_credit',delta:30000,invoiceTotal:30000,credit:0},
    {id:'ldg-2',date:'2026-01-02',type:'invoice_cash',delta:0,invoiceTotal:10000,paidAmount:10000},
  ]);
  assert.deepEqual([p.sales,p.paymentsTotal,p.totalBalance],[40000,10000,30000]);
});

test('first opening and net purchases reconcile without counting reversed payments twice', async () => {
  const {statementPeriod} = await import('../src/pages/customer/statement.js');
  const movements = [
    data[0],
    {id:'ldg-9',date:'2026-01-02',type:'invoice_partial',invoiceKey:'ldg-9',
      invoiceTotal:40000,paidAmount:20000,delta:20000},
    {id:'ldg-10',date:'2026-01-03',type:'opening_adjustment',paymentType:'SALE_EDIT',
      invoiceKey:'ldg-9',finalInvoice:{total:45000,paid:10000},delta:15000},
    {id:'ldg-11',date:'2026-01-03',type:'invoice_cash',invoiceKey:'ldg-11',
      invoiceTotal:5000,paidAmount:35000,delta:-30000},
    {id:'ldg-12',date:'2026-01-04',type:'opening_adjustment',paymentType:'SALE_DELETE',
      invoiceKey:'ldg-11',finalInvoice:{total:0,paid:0},delta:30000},
    {id:'ldg-13',date:'2026-01-04',type:'payment',delta:-60000},
  ];
  const all = statementPeriod(movements);
  assert.deepEqual([all.openingBalance,all.sales,all.paymentsTotal,all.totalBalance,all.adjustments],
    [100000,45000,70000,75000,0]);
  const before = statementPeriod(movements,'','2026-01-02');
  assert.deepEqual([before.sales,before.paymentsTotal,before.totalBalance],[40000,20000,120000]);
  const after = statementPeriod(movements,'2026-01-03','','adjustment');
  assert.deepEqual([after.openingBalance,after.sales,after.paymentsTotal,after.totalBalance,after.rows.length],
    [120000,5000,50000,75000,2]);
});

test('voucher changes and manual balance corrections stay separate', async () => {
  const {statementPeriod} = await import('../src/pages/customer/statement.js');
  const movements = [data[0], data[1],
    {id:'ldg-11',date:'2026-01-04',type:'opening_adjustment',voucherChange:true,delta:-10000},
    {id:'ldg-12',date:'2026-01-05',type:'opening_adjustment',voucherChange:true,delta:40000},
    {id:'ldg-13',date:'2026-01-06',type:'opening',delta:2500},
  ];
  assert.equal(statementPeriod(movements,'','2026-01-04').paymentsTotal,40000);
  const p = statementPeriod(movements);
  assert.deepEqual([p.openingBalance,p.paymentsTotal,p.adjustments,p.totalBalance],[100000,0,2500,102500]);
});

test('historical edits with no breakdown preserve the ledger balance without guessing payments', async () => {
  const {statementPeriod} = await import('../src/pages/customer/statement.js');
  const edit = {type:'opening_adjustment',paymentType:'SALE_EDIT',invoiceKey:'ldg-1'};
  const movements = [
    {...edit,id:'ldg-1',date:'2026-01-01',delta:20000},
    {...edit,id:'ldg-2',date:'2026-01-02',delta:10000,finalInvoice:{total:50000,paid:20000}},
  ];
  const partial = statementPeriod(movements,'','2026-01-01');
  assert.deepEqual([partial.sales,partial.paymentsTotal,partial.totalBalance],[null,null,20000]);
  const all = statementPeriod(movements);
  assert.deepEqual([all.sales,all.paymentsTotal,all.totalBalance],[50000,20000,30000]);
});
