import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ACTION_TYPES, WS_HEARTBEAT_INTERVAL_MS } from '../src/constants/messageConstants.js';
import { loadAssistant } from './load-assistant.mjs';

const KEEP_ALIVE = ACTION_TYPES.BIZ3_KEEP_ALIVE;
// 測試用的憑證寫成「帳號.第幾張」
const tokenSubject = (token) => String(token ?? '').split('.')[0];
// 等憑證來源的 Promise 和它後面接的事都跑完；setImmediate 排在所有微任務之後
const settle = () => new Promise(setImmediate);

// keepsBackgroundConnection：App 讓沒有顯示的頁面也維持連線（appBridge 的 appShells）；瀏覽器沒有 App，是 false
function setup(t, { visible = true, onLine = true, keepsBackgroundConnection = false } = {}) {
  let clock = 1_700_000_000_000;
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  t.mock.method(Date, 'now', () => clock);
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});

  const sockets = [];
  class Socket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 3;
    readyState = Socket.CONNECTING;
    sent = [];
    constructor(url) {
      this.url = url;
      this.token = new URL(url).searchParams.get('token');
      sockets.push(this);
    }
    send(text) {
      this.sent.push(JSON.parse(text));
    }
    close() {
      if (this.readyState === Socket.CLOSED) return;
      this.readyState = Socket.CLOSED;
      this.onclose?.({ code: 1006 });
    }
    // 連上；id 給了就連同第一個 keep-alive 的回覆一起到
    open(id) {
      this.readyState = Socket.OPEN;
      this.onopen?.();
      if (id) this.reply({ action: KEEP_ALIVE, connectionId: id });
    }
    reply(message) {
      this.onmessage?.({ data: JSON.stringify(message) });
    }
    actions() {
      return this.sent.map((message) => message.action);
    }
  }

  const page = Object.assign(new EventTarget(), { location: { origin: 'https://app.invalid' } });
  const doc = Object.assign(new EventTarget(), { visibilityState: visible ? 'visible' : 'hidden' });
  const network = { onLine };
  const globals = { window: page, document: doc, navigator: network, WebSocket: Socket };
  const before = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => {
    for (const [name, descriptor] of before)
      descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name];
  });

  const module = loadAssistant('src/websocket/WebSocketManager.ts', {
    'src/env_config': { envConfig: { getConfigAwsUrl: () => 'wss://cloud.invalid/' } },
    '@/i18n': { __esModule: true, default: { language: 'ja' } },
    '@/services/appBuildVersion': { appUpdateEnabled: false },
    '@/services/operationFailure': { reportFailure() {} },
    '@/services/appSession': { tokenSubject },
    '@/services/appBridge': { appKeepsBackgroundConnection: keepsBackgroundConnection },
  });
  const manager = module.default;
  const env = {
    module,
    manager,
    sockets,
    token: 'alice.1',
    asked: 0,
    announced: [],
    get last() {
      return sockets.at(-1);
    },
    // 時間照常走：計時器一秒一秒到期
    advance(ms) {
      for (let passed = 0; passed < ms; passed += 1000) {
        clock += 1000;
        t.mock.timers.tick(1000);
      }
    },
    // 計時器停住一段時間（系統休眠、背景頁面被節流），之後才又跑到下一次
    async stall(ms) {
      clock += ms;
      env.advance(2000);
      await settle();
    },
    async show(shown) {
      doc.visibilityState = shown ? 'visible' : 'hidden';
      doc.dispatchEvent(new Event('visibilitychange'));
      await settle();
    },
    async online() {
      network.onLine = true;
      page.dispatchEvent(new Event('online'));
      await settle();
    },
    offline() {
      network.onLine = false;
      page.dispatchEvent(new Event('offline'));
    },
    async connect() {
      manager.connect();
      await settle();
    },
    // 載入後連上第一條連線
    async start(id = 'A') {
      await env.connect();
      env.last.open(id);
    },
  };
  manager.setTokenProvider(async () => {
    env.asked++;
    return env.token;
  });
  manager.onConnectionIdChange((id) => env.announced.push(id));
  return env;
}

test('看不見、沒有連線：計時器停頓、網路恢復、退避到期都不建連', async (t) => {
  const env = setup(t);
  await env.start();
  await env.show(false);
  env.last.close();
  await env.stall(10000);
  await env.online();
  env.advance(60000);
  await settle();
  assert.equal(env.sockets.length, 1);
  assert.equal(env.asked, 1);
});

test('看不見、連線開著：計時器停頓不探測；五分鐘心跳照送；沒有回覆就放掉連線，不重建', async (t) => {
  const env = setup(t);
  await env.start();
  await env.show(false);
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE]);
  await env.stall(10000);
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE]);
  env.advance(WS_HEARTBEAT_INTERVAL_MS);
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE, KEEP_ALIVE]);
  env.last.reply({ action: KEEP_ALIVE, connectionId: 'A' });
  assert.equal(env.manager.getStatus(), env.module.WS_STATUS.CONNECTED);
  env.advance(WS_HEARTBEAT_INTERVAL_MS);
  const lost = [];
  env.manager.onSocketLost(() => lost.push('lost'));
  env.advance(60000);
  await settle();
  assert.deepEqual(lost, ['lost']);
  assert.equal(env.manager.getStatus(), env.module.WS_STATUS.DISCONNECTED);
  assert.equal(env.sockets.length, 1);
});

test('看不見、沒有連線：送出請求就建一條連線，連上後照順序補發；兩筆請求只建一條', async (t) => {
  const env = setup(t);
  await env.start();
  await env.show(false);
  env.last.close();
  await env.manager.sendMessage({ action: 'first' });
  await env.manager.sendMessage({ action: 'second' });
  await settle();
  assert.equal(env.sockets.length, 2);
  env.last.open('B');
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE, 'first', 'second']);
  // 看不見：新連線不通知，常駐讀取不重送
  assert.deepEqual(env.announced, []);
});

test('看不見、沒有連線：不排隊的請求照樣失敗，同時建一條連線', async (t) => {
  const env = setup(t);
  await env.start();
  await env.show(false);
  env.last.close();
  await assert.rejects(env.manager.sendMessage({ action: 'command' }, false), /Connection unavailable/);
  await settle();
  assert.equal(env.sockets.length, 2);
  env.last.open('B');
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE]);
  await env.manager.sendMessage({ action: 'command' }, false);
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE, 'command']);
});

test('看得見：斷線後退避重連；到期前變成看不見就不連；再看得見才連', async (t) => {
  const env = setup(t);
  await env.start();
  env.last.close();
  assert.equal(env.sockets.length, 1);
  env.advance(1000);
  await settle();
  assert.equal(env.sockets.length, 2);
  env.last.close();
  await env.show(false);
  env.advance(60000);
  await settle();
  assert.equal(env.sockets.length, 2);
  await env.show(true);
  assert.equal(env.sockets.length, 3);
});

test('每次建連都帶憑證來源當下給的憑證，每條連線只問一次', async (t) => {
  const env = setup(t);
  await env.start();
  assert.equal(env.last.token, 'alice.1');
  env.token = 'alice.2';
  env.last.close();
  env.advance(1000);
  await settle();
  assert.equal(env.sockets.length, 2);
  assert.equal(env.last.token, 'alice.2');
  assert.equal(env.asked, 2);
});

test('同一個帳號換了新憑證：連線留著，只探測；換了帳號：換一條連線並通知', async (t) => {
  const env = setup(t);
  await env.start();
  let accounts = 0;
  env.manager.onAccountChange(() => accounts++);
  env.token = 'alice.2';
  await env.connect();
  assert.equal(env.sockets.length, 1);
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE, KEEP_ALIVE]);
  assert.equal(accounts, 0);
  env.token = 'bob.1';
  const lost = [];
  env.manager.onSocketLost(() => lost.push(env.manager.getAccountSubject()));
  await env.connect();
  assert.equal(env.sockets.length, 2);
  assert.equal(env.sockets[0].readyState, 3);
  assert.equal(env.last.token, 'bob.1');
  assert.equal(accounts, 1);
  // 舊連線沒了的時候帳號已經換了：舊帳號還在排隊的請求不算「還會送出」
  assert.deepEqual(lost, ['bob']);
});

test('拿不到憑證：不建連；沒有帳號不重試；有帳號時看得見才重試', async (t) => {
  const env = setup(t);
  env.token = '';
  await env.connect();
  env.advance(60000);
  await settle();
  assert.equal(env.sockets.length, 0);
  assert.equal(env.asked, 1);

  env.token = 'alice.1';
  await env.start();
  env.token = '';
  env.last.close();
  env.advance(1000);
  await settle();
  assert.equal(env.asked, 3);
  env.advance(1500);
  await settle();
  assert.equal(env.asked, 4);
  assert.equal(env.sockets.length, 1);

  await env.show(false);
  env.advance(60000);
  await settle();
  assert.equal(env.asked, 4);
  // 有請求在排隊：看不見也繼續重試，到請求被撤掉為止
  const queued = { action: 'queued' };
  await env.manager.sendMessage(queued);
  await settle();
  assert.equal(env.asked, 5);
  env.advance(10000);
  await settle();
  assert.equal(env.asked, 6);
  env.manager.dropQueued(queued);
  env.advance(60000);
  await settle();
  assert.equal(env.asked, 6);
  assert.equal(env.sockets.length, 1);
});

test('等憑證的時候登出：之後不建連', async (t) => {
  const env = setup(t);
  let give;
  env.manager.setTokenProvider(() => new Promise((resolve) => (give = resolve)));
  env.manager.connect();
  env.manager.closeConnection(true);
  give('alice.1');
  await settle();
  assert.equal(env.sockets.length, 0);
});

test('等憑證的時候換了帳號、這次沒拿到憑證：替後來要連線的再問一次', async (t) => {
  const env = setup(t);
  const gives = [];
  env.manager.setTokenProvider(() => new Promise((resolve) => gives.push(resolve)));
  env.manager.connect();
  env.manager.connect();
  gives[0]('');
  await settle();
  assert.equal(gives.length, 2);
  gives[1]('bob.1');
  await settle();
  assert.equal(env.sockets.length, 1);
  assert.equal(env.last.token, 'bob.1');
});

test('新連線的通知：第一條不通知；看得見時換了連線通知一次', async (t) => {
  const env = setup(t);
  await env.start('A');
  assert.deepEqual(env.announced, []);
  env.last.close();
  env.advance(1000);
  await settle();
  env.last.open('B');
  env.last.reply({ action: KEEP_ALIVE, connectionId: 'B' });
  assert.deepEqual(env.announced, ['B']);
});

test('新連線的通知：看不見時換了兩次連線都不通知，看得見時只通知最後那一條', async (t) => {
  const env = setup(t);
  await env.start('A');
  await env.show(false);
  for (const id of ['B', 'C']) {
    env.last.close();
    await env.manager.sendMessage({ action: 'request' });
    await settle();
    env.last.open(id);
  }
  assert.deepEqual(env.announced, []);
  await env.show(true);
  assert.deepEqual(env.announced, ['C']);
  assert.equal(env.sockets.length, 3);
  await env.show(false);
  await env.show(true);
  assert.deepEqual(env.announced, ['C']);
});

test('新連線的通知：看不見時載入的頁面，第一條連線沒了、請求開了第二條，看得見時通知', async (t) => {
  const env = setup(t, { visible: false });
  await env.start('A');
  env.last.close();
  await env.manager.sendMessage({ action: 'request' });
  await settle();
  env.last.open('B');
  assert.deepEqual(env.announced, []);
  await env.show(true);
  assert.deepEqual(env.announced, ['B']);
});

test('開著但閒置過久的連線當成沒有：送出請求就換一條，連上後補發', async (t) => {
  const env = setup(t, { visible: false });
  await env.start('A');
  // 計時器整段停住，心跳沒跑
  await env.stall(1.5 * WS_HEARTBEAT_INTERVAL_MS + 1000);
  assert.equal(env.sockets.length, 1);
  await env.manager.sendMessage({ action: 'request' });
  await settle();
  assert.equal(env.sockets.length, 2);
  assert.equal(env.sockets[0].readyState, 3);
  assert.deepEqual(env.sockets[0].actions(), [KEEP_ALIVE]);
  env.last.open('B');
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE, 'request']);
});

test('看得見、連線開著：計時器停頓後探測；沒有回覆就換一條', async (t) => {
  const env = setup(t);
  await env.start('A');
  await env.stall(10000);
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE, KEEP_ALIVE]);
  assert.equal(env.sockets.length, 1);
  env.advance(3000);
  await settle();
  assert.equal(env.sockets.length, 2);
});

test('看不見、有請求在排隊：這一次沒連上（關閉、五秒連不上）就退避再連，連上後補發；之後不再自己連', async (t) => {
  const env = setup(t);
  await env.start();
  await env.show(false);
  env.last.close();
  await env.manager.sendMessage({ action: 'request' });
  await settle();
  assert.equal(env.sockets.length, 2);
  // 第一次：被關閉
  env.last.close();
  env.advance(1000);
  await settle();
  assert.equal(env.sockets.length, 3);
  // 第二次：五秒沒連上
  env.advance(5000);
  assert.equal(env.sockets[2].readyState, 3);
  env.advance(2000);
  await settle();
  assert.equal(env.sockets.length, 4);
  env.last.open('B');
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE, 'request']);
  // 佇列空了：連線再沒了也不重連
  env.last.close();
  env.advance(60000);
  await settle();
  assert.equal(env.sockets.length, 4);
});

test('網路斷開：連線當成沒了；看不見時網路恢復不建連，請求來了才建一條新的並補發', async (t) => {
  const env = setup(t);
  await env.start();
  await env.show(false);
  const lost = [];
  env.manager.onSocketLost(() => lost.push('lost'));
  env.offline();
  assert.deepEqual(lost, ['lost']);
  assert.equal(env.sockets[0].readyState, 3);
  await env.online();
  assert.equal(env.sockets.length, 1);
  // 不排隊的請求當場失敗，不送進舊連線
  await assert.rejects(env.manager.sendMessage({ action: 'command' }, false), /Connection unavailable/);
  await env.manager.sendMessage({ action: 'request' });
  await settle();
  assert.equal(env.sockets.length, 2);
  assert.deepEqual(env.sockets[0].actions(), [KEEP_ALIVE]);
  env.last.open('B');
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE, 'request']);
});

test('網路斷開又恢復、頁面看得見：建一條新連線並通知一次', async (t) => {
  const env = setup(t);
  await env.start();
  env.offline();
  await env.online();
  assert.equal(env.sockets.length, 2);
  env.last.open('B');
  assert.deepEqual(env.announced, ['B']);
});

test('新連線的通知：看不見時開的連線已經沒了，看得見時不通知；等下一條連上才通知一次', async (t) => {
  const env = setup(t);
  await env.start('A');
  await env.show(false);
  env.last.close();
  await env.manager.sendMessage({ action: 'request' });
  await settle();
  env.last.open('B');
  env.last.close();
  await env.show(true);
  assert.deepEqual(env.announced, []);
  assert.equal(env.sockets.length, 3);
  // 新連線開了、編號還沒回來的這一刻再變成看得見，也不通知舊的
  env.last.open();
  await env.show(false);
  await env.show(true);
  assert.deepEqual(env.announced, []);
  env.last.reply({ action: KEEP_ALIVE, connectionId: 'C' });
  assert.deepEqual(env.announced, ['C']);
});

test('新連線的通知：看不見時開的連線閒置過久，看得見時不通知它；換上的那一條通知一次', async (t) => {
  const env = setup(t);
  await env.start('A');
  await env.show(false);
  env.last.close();
  await env.manager.sendMessage({ action: 'request' });
  await settle();
  env.last.open('B');
  await env.stall(1.5 * WS_HEARTBEAT_INTERVAL_MS + 1000);
  await env.show(true);
  assert.deepEqual(env.announced, []);
  assert.equal(env.sockets.length, 3);
  env.last.open('C');
  assert.deepEqual(env.announced, ['C']);
});

test('載入時沒有網路、請求被拒絕：網路恢復後的第一條連線也通知', async (t) => {
  const env = setup(t, { onLine: false });
  await env.connect();
  await assert.rejects(env.manager.sendMessage({ action: 'read' }), /Connection unavailable/);
  assert.equal(env.sockets.length, 0);
  await env.online();
  assert.equal(env.sockets.length, 1);
  env.last.open('A');
  assert.deepEqual(env.announced, ['A']);
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE]);
});

test('載入時沒有網路、沒有人送過請求：網路恢復後的第一條連線也通知', async (t) => {
  const env = setup(t, { onLine: false });
  await env.connect();
  await env.online();
  env.last.open('A');
  assert.deepEqual(env.announced, ['A']);
});

test('第一條連線連上前請求已經逾時被撤掉：第一條連線也通知', async (t) => {
  const env = setup(t);
  const read = { action: 'read' };
  await env.manager.sendMessage(read);
  await settle();
  env.manager.dropQueued(read);
  env.last.open('A');
  assert.deepEqual(env.announced, ['A']);
});

test('第一條連線還沒回編號就沒了：下一條連線通知', async (t) => {
  const env = setup(t);
  await env.connect();
  env.last.open();
  env.last.close();
  env.advance(1000);
  await settle();
  env.last.open('B');
  assert.deepEqual(env.announced, ['B']);
});

// ---- App 讓沒有顯示的頁面也維持連線：頁面看不見時和看得見時一樣 ----
const kept = { keepsBackgroundConnection: true };

test('維持背景連線、看不見：斷線後自己退避重連，每次都帶當下的憑證；新連線當場通知', async (t) => {
  const env = setup(t, kept);
  await env.start('A');
  await env.show(false);
  env.token = 'alice.2';
  env.last.close();
  assert.equal(env.sockets.length, 1);
  env.advance(1000);
  await settle();
  assert.equal(env.sockets.length, 2);
  assert.equal(env.last.token, 'alice.2');
  // 這一次沒連上：繼續退避
  env.last.close();
  env.advance(1500);
  await settle();
  assert.equal(env.sockets.length, 3);
  env.last.open('B');
  assert.deepEqual(env.announced, ['B']);
  // 變成看得見時不再通知同一條
  await env.show(true);
  assert.deepEqual(env.announced, ['B']);
});

test('維持背景連線、看不見：自己重連之後，不排隊的指令第一次就送出', async (t) => {
  const env = setup(t, kept);
  await env.start('A');
  await env.show(false);
  env.last.close();
  env.advance(1000);
  await settle();
  env.last.open('B');
  await env.manager.sendMessage({ action: 'command' }, false);
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE, 'command']);
  assert.equal(env.sockets.length, 2);
});

test('開著但閒置過久的連線：不排隊的指令照樣當場送出，不換連線', async (t) => {
  const env = setup(t, { visible: false });
  await env.start('A');
  await env.stall(1.5 * WS_HEARTBEAT_INTERVAL_MS + 1000);
  await env.manager.sendMessage({ action: 'command' }, false);
  await settle();
  assert.equal(env.sockets.length, 1);
  assert.deepEqual(env.sockets[0].actions(), [KEEP_ALIVE, 'command']);
});

test('維持背景連線、從不顯示的頁面：第一條連線不通知；之後每條新連線都通知', async (t) => {
  const env = setup(t, { ...kept, visible: false });
  await env.start('A');
  assert.deepEqual(env.announced, []);
  env.last.close();
  env.advance(1000);
  await settle();
  env.last.open('B');
  env.last.close();
  env.advance(1000);
  await settle();
  env.last.open('C');
  assert.deepEqual(env.announced, ['B', 'C']);
});

test('維持背景連線、看不見、連線開著：計時器停頓後探測；沒有回覆就換一條', async (t) => {
  const env = setup(t, kept);
  await env.start('A');
  await env.show(false);
  await env.stall(10000);
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE, KEEP_ALIVE]);
  assert.equal(env.sockets.length, 1);
  env.advance(3000);
  await settle();
  assert.equal(env.sockets.length, 2);
});

test('維持背景連線、看不見：五分鐘心跳沒有回覆就換一條', async (t) => {
  const env = setup(t, kept);
  await env.start('A');
  await env.show(false);
  env.advance(WS_HEARTBEAT_INTERVAL_MS);
  assert.deepEqual(env.last.actions(), [KEEP_ALIVE, KEEP_ALIVE]);
  env.advance(3000);
  await settle();
  assert.equal(env.sockets.length, 2);
});

test('維持背景連線、看不見：網路斷開又恢復，自己建一條新連線並通知一次', async (t) => {
  const env = setup(t, kept);
  await env.start('A');
  await env.show(false);
  env.offline();
  await env.online();
  assert.equal(env.sockets.length, 2);
  env.last.open('B');
  assert.deepEqual(env.announced, ['B']);
});

test('維持背景連線、看不見、沒有連線：計時器停頓就建連', async (t) => {
  const env = setup(t, kept);
  await env.start('A');
  await env.show(false);
  env.offline();
  // 網路回來了但沒有 online 事件：下一次計時器停頓補上
  await env.stall(10000);
  assert.equal(env.sockets.length, 1);
  globalThis.navigator.onLine = true;
  await env.stall(10000);
  assert.equal(env.sockets.length, 2);
});

test('哪個 App 維持背景連線寫在 appShells：一個有、一個沒有，瀏覽器沒有', (t) => {
  const before = ['window', 'navigator'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  t.after(() => {
    for (const [name, descriptor] of before)
      descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name];
  });
  const keeps = (userAgent) => {
    Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true, writable: true });
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent }, configurable: true, writable: true });
    return loadAssistant('src/services/appBridge').appKeepsBackgroundConnection;
  };
  // App 的標記只寫在 appBridge.js：從那裡讀出來
  const source = readFileSync(new URL('../src/services/appBridge.js', import.meta.url), 'utf8');
  const markers = [...source.matchAll(/marker: '([^']+)'/g)].map((match) => match[1]);
  assert.deepEqual(markers.map((marker) => keeps(`Mozilla/5.0 Mobile ${marker}`)).sort(), [false, true]);
  assert.equal(keeps('Mozilla/5.0 (Macintosh) Chrome/120 Safari/537.36'), false);
});

// ---- App 的雲端請求（原生藍牙層的歷史、電量、訪客鑰匙簽名都走這裡） ----
function setupOperations(t, options) {
  const env = setup(t, options);
  const { appOperation } = loadAssistant('src/services/appOperations', {
    '@/websocket/WebSocketManager.ts': env.module,
    '@/services/appSession': {
      appRequestContext: async () => ({ subject: 'alice', identityId: 'install-1', isCurrent: () => true }),
    },
  });
  // 結果先記下來：請求失敗時不會變成沒人接的 rejection
  env.operate = (op) => {
    const outcome = {};
    appOperation(op, {}).then(
      (data) => (outcome.data = data),
      (error) => (outcome.error = error)
    );
    return outcome;
  };
  env.operations = () => env.last.sent.filter((message) => message.action === 'biz3AppOperations');
  return env;
}

test('App 雲端請求：沒有連線時先建連，連上後送出並拿到結果', async (t) => {
  const env = setupOperations(t, { visible: false });
  await env.start('A');
  env.last.close();
  const outcome = env.operate('history');
  await settle();
  assert.equal(env.sockets.length, 2);
  assert.deepEqual(outcome, {});
  env.last.open('B');
  const [sent] = env.operations();
  assert.equal(sent.op, 'history');
  env.last.reply({ action: 'biz3AppOperations', requestId: sent.requestId, success: true, data: { saved: 1 } });
  await settle();
  assert.deepEqual(outcome, { data: { saved: 1 } });
});

test('App 雲端請求：還在排隊時連線沒了不算失敗；送出後連線沒了以 offline 收場', async (t) => {
  const env = setupOperations(t, { visible: false });
  await env.start('A');
  env.last.close();
  const outcome = env.operate('battery');
  await settle();
  // 建到一半的連線沒了：請求還在排隊
  env.last.close();
  await settle();
  assert.deepEqual(outcome, {});
  // 下一筆請求再開一條連線，兩筆一起送出
  const next = env.operate('history');
  await settle();
  assert.equal(env.sockets.length, 3);
  env.last.open('C');
  assert.deepEqual(
    env.operations().map((message) => message.op),
    ['battery', 'history']
  );
  env.last.close();
  await settle();
  assert.equal(outcome.error.code, 'offline');
  assert.equal(next.error.code, 'offline');
});

test('App 雲端請求：看不見時第一次沒連上，退避再連後送出並拿到結果，不等到逾時', async (t) => {
  const env = setupOperations(t, { visible: false });
  await env.start('A');
  env.last.close();
  const outcome = env.operate('signGuestKey');
  await settle();
  env.last.close();
  env.advance(1000);
  await settle();
  assert.equal(env.sockets.length, 3);
  env.last.open('B');
  const [sent] = env.operations();
  assert.equal(sent.op, 'signGuestKey');
  env.last.reply({ action: 'biz3AppOperations', requestId: sent.requestId, success: true, data: { signed: 1 } });
  await settle();
  assert.deepEqual(outcome, { data: { signed: 1 } });
});

test('App 雲端請求：網路斷開時已經送出的請求當場以 offline 收場', async (t) => {
  const env = setupOperations(t, { visible: false });
  await env.start('A');
  const outcome = env.operate('history');
  await settle();
  assert.equal(env.operations().length, 1);
  env.offline();
  await settle();
  assert.equal(outcome.error.code, 'offline');
});

test('App 雲端請求：排隊 28 秒還沒連上就以 timeout 收場，之後連上也不補發', async (t) => {
  const env = setupOperations(t, { visible: false });
  await env.start('A');
  env.last.close();
  const outcome = env.operate('signGuestKey');
  await settle();
  env.advance(28000);
  await settle();
  assert.equal(outcome.error.code, 'timeout');
  env.last.open('B');
  assert.deepEqual(env.operations(), []);
});
