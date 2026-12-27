import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyOrderDocumentForm, orderDocumentQuery } from '../src/services/orderDocumentSearch.js';

const form = {
  dateKind: 'issued',
  from: '2026-12-01',
  to: '2026-12-31',
  minAmount: '',
  maxAmount: '',
  addressee: '',
  orderNumber: '',
};

test('空白的欄位不送：只有店、日期種類和日期', () => {
  assert.deepEqual(orderDocumentQuery(form), { store: 'jp', dateKind: 'issued', from: '2026-12-01', to: '2026-12-31' });
});

test('金額轉成數字，宛名和訂單編號去掉前後空白', () => {
  assert.deepEqual(
    orderDocumentQuery({
      ...form,
      dateKind: 'ordered',
      minAmount: ' 0 ',
      maxAmount: '12060',
      addressee: ' 株式会社テスト ',
      orderNumber: ' JP#7 ',
    }),
    {
      store: 'jp',
      dateKind: 'ordered',
      from: '2026-12-01',
      to: '2026-12-31',
      minAmount: 0,
      maxAmount: 12060,
      addressee: '株式会社テスト',
      orderNumber: 'JP#7',
    }
  );
});

test('有訂單編號時日期可以不填；日期只填一邊就不送日期', () => {
  assert.deepEqual(orderDocumentQuery({ ...form, from: '', to: '', orderNumber: '7' }), {
    store: 'jp',
    dateKind: 'issued',
    orderNumber: '7',
  });
  assert.deepEqual(orderDocumentQuery({ ...form, to: '', orderNumber: '7' }), {
    store: 'jp',
    dateKind: 'issued',
    orderNumber: '7',
  });
});

test('還不能查：沒有訂單編號而日期沒填齊，或金額不是數字', () => {
  for (const change of [{ from: '' }, { to: '' }, { from: '', to: '' }, { minAmount: 'abc' }, { maxAmount: '1,000' }])
    assert.equal(orderDocumentQuery({ ...form, ...change }), null, JSON.stringify(change));
});

test('剛打開的表單只填訂單編號就能查，而且不帶日期：以前的開立紀錄不會被今天的日期篩掉', () => {
  const opened = emptyOrderDocumentForm();
  assert.equal(orderDocumentQuery(opened), null);
  assert.deepEqual(orderDocumentQuery({ ...opened, orderNumber: 'JP#12345' }), {
    store: 'jp',
    dateKind: 'issued',
    orderNumber: 'JP#12345',
  });
});
