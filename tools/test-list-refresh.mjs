import assert from 'node:assert/strict';
import test from 'node:test';
import { createListRefresh } from '../src/services/listRefresh.js';

const personal = { op: 'getCompanyDevice', companyID: 'personal' };

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  const queued = new Set();
  const refresh = createListRefresh(
    (message) => sent.push(message),
    (message) => queued.has(message)
  );
  return { sent, queued, refresh };
}

test('在途期间的多次请求只在回包后补拉一次', (t) => {
  const { sent, refresh } = setup(t);
  for (let i = 0; i < 5; i++) refresh.request({ ...personal });
  assert.equal(sent.length, 1);
  refresh.settle();
  assert.equal(sent.length, 2);
  refresh.settle();
  assert.equal(sent.length, 2);
  assert.equal(refresh.pending(), false);
});

test('还在断线队列里的请求连上后才发，不必再补拉', (t) => {
  const { sent, queued, refresh } = setup(t);
  refresh.request({ ...personal });
  queued.add(sent[0]);
  refresh.request({ ...personal });
  refresh.lost();
  assert.equal(refresh.pending(), true);
  queued.clear();
  refresh.settle();
  assert.equal(sent.length, 1);
});

test('连接断开后，已发出的请求不再挡住下一次', (t) => {
  const { sent, refresh } = setup(t);
  refresh.request({ ...personal });
  refresh.lost();
  refresh.request({ ...personal });
  assert.equal(sent.length, 2);
});

test('换公司立即读取，不等上一家公司的回包', (t) => {
  const { sent, refresh } = setup(t);
  refresh.request({ ...personal });
  refresh.request({ ...personal, companyID: 'office' });
  assert.deepEqual(
    sent.map((message) => message.companyID),
    ['personal', 'office']
  );
});

test('没有回包时到期放行，并补上期间要的那一次', (t) => {
  const { sent, queued, refresh } = setup(t);
  refresh.request({ ...personal });
  queued.add(sent[0]);
  t.mock.timers.tick(16000);
  assert.equal(refresh.pending(), true);
  queued.clear();
  refresh.request({ ...personal });
  t.mock.timers.tick(16000);
  assert.equal(sent.length, 2);
  t.mock.timers.tick(16000);
  assert.equal(refresh.pending(), false);
});
