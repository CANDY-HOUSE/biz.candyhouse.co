import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAssistant } from './load-assistant.mjs';

// 每個測試一份乾淨的帳本
function ledger(t, rows) {
  const store = new Map([['appGuestDevices', JSON.stringify(rows)]]);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    },
  });
  t.after(() =>
    original ? Object.defineProperty(globalThis, 'localStorage', original) : delete globalThis.localStorage
  );
  return loadAssistant('src/services/guestDevices.js');
}
const held = (count, subUUID = 'installation') =>
  Array.from({ length: count }, (_, index) => ({
    subUUID,
    deviceUUID: `device-${index + 1}`,
    deviceName: `Door ${index + 1}`,
    keyLevel: 0,
    orderKey: index,
  }));
const deviceKey = async (deviceUUID) => ({ deviceUUID, secretKey: 'held-on-the-phone' });
const acceptAll = async (keys) => ({
  uploaded: keys.map((key) => key.deviceUUID.toUpperCase()),
  rejected: [],
  failed: [],
});
const left = (devices) => devices.guestDevices().map((item) => item.deviceUUID);

test('登入後安裝身份持有的鑰匙全數帶進帳號，帳本清空', async (t) => {
  const devices = ledger(t, held(2));
  const calls = [];
  const outcome = await devices.carryInstallationKeys({
    account: 'account',
    deviceKey,
    upload: async (keys, source) => {
      calls.push([keys, source]);
      return acceptAll(keys);
    },
    isCurrent: () => true,
  });
  assert.deepEqual(outcome, { carried: 2, rejected: [], failed: [] });
  assert.deepEqual(calls, [
    [
      [
        { deviceUUID: 'device-1', secretKey: 'held-on-the-phone', deviceName: 'Door 1', keyLevel: 0, orderKey: 0 },
        { deviceUUID: 'device-2', secretKey: 'held-on-the-phone', deviceName: 'Door 2', keyLevel: 0, orderKey: 1 },
      ],
      'installation',
    ],
  ]);
  assert.deepEqual(left(devices), []);
});

const mismatch = { reason: 'KEY_MISMATCH', message: 'The key differs from the one the cloud holds for this device' };
const throttled = { reason: 'KEY_TRANSFER_FAILED', message: 'ProvisionedThroughputExceededException: Rate exceeded' };

test('雲端的定論（rejected）：從帳本移除、不再重送，原因碼與原文交回；其餘照常收下', async (t) => {
  const devices = ledger(t, held(3));
  const sent = [];
  const upload = async (keys) => {
    sent.push(keys.map((key) => key.deviceUUID));
    return {
      uploaded: ['DEVICE-1'],
      rejected: [
        { deviceUUID: 'DEVICE-2', ...mismatch },
        { deviceUUID: 'DEVICE-3', ...mismatch },
      ],
      failed: [],
    };
  };
  const outcome = await devices.carryInstallationKeys({ account: 'account', deviceKey, upload, isCurrent: () => true });
  assert.equal(outcome.carried, 1);
  assert.deepEqual(
    outcome.rejected.map(({ item, error }) => [item.deviceUUID, item.deviceName, error]),
    [
      ['device-2', 'Door 2', mismatch],
      ['device-3', 'Door 3', mismatch],
    ]
  );
  assert.deepEqual(outcome.failed, []);
  assert.deepEqual(left(devices), []);
  // 再跑一次：帳本已空，什麼都不送，也沒有東西可說
  assert.deepEqual(
    await devices.carryInstallationKeys({ account: 'account', deviceKey, upload, isCurrent: () => true }),
    { carried: 0, rejected: [], failed: [] }
  );
  assert.equal(sent.length, 1);
});

test('這一次沒做成（failed）：留在帳本，下次再送，原因碼與原文交回', async (t) => {
  const devices = ledger(t, held(2));
  const replies = [
    { uploaded: ['DEVICE-1'], rejected: [], failed: [{ deviceUUID: 'DEVICE-2', ...throttled }] },
    { uploaded: ['DEVICE-2'], rejected: [], failed: [] },
  ];
  const sent = [];
  const upload = async (keys) => {
    sent.push(keys.map((key) => key.deviceUUID));
    return replies.shift();
  };
  const first = await devices.carryInstallationKeys({ account: 'account', deviceKey, upload, isCurrent: () => true });
  assert.equal(first.carried, 1);
  assert.deepEqual(first.rejected, []);
  assert.deepEqual(first.failed, [{ item: held(2)[1], error: throttled }]);
  assert.deepEqual(left(devices), ['device-2']);
  const second = await devices.carryInstallationKeys({ account: 'account', deviceKey, upload, isCurrent: () => true });
  assert.deepEqual(second, { carried: 1, rejected: [], failed: [] });
  assert.deepEqual(sent, [['device-1', 'device-2'], ['device-2']]);
  assert.deepEqual(left(devices), []);
});

test('回覆漏報了某一把：帶事實的錯誤放在回傳的 error，帳本一把也不動', async (t) => {
  const devices = ledger(t, held(3));
  const outcome = await devices.carryInstallationKeys({
    account: 'account',
    deviceKey,
    upload: async () => ({ uploaded: ['DEVICE-1'], rejected: [{ deviceUUID: 'DEVICE-2', ...mismatch }], failed: [] }),
    isCurrent: () => true,
  });
  assert.equal(outcome.error.message, 'uploadKeys reply does not report DEVICE-3');
  assert.deepEqual({ ...outcome, error: undefined }, { carried: 0, rejected: [], failed: [], error: undefined });
  assert.deepEqual(left(devices), ['device-1', 'device-2', 'device-3']);
});

test('一把鑰匙向原生取不到時只有那一把沒做成（留在帳本），原因是原生的原文，其餘照送', async (t) => {
  const devices = ledger(t, held(3));
  const native = Object.assign(new Error('errSecItemNotFound'), { code: -25300 });
  const sent = [];
  const outcome = await devices.carryInstallationKeys({
    account: 'account',
    deviceKey: async (deviceUUID) => {
      if (deviceUUID === 'device-2') throw native;
      return deviceKey(deviceUUID);
    },
    upload: async (keys) => {
      sent.push(...keys.map((key) => key.deviceUUID));
      return acceptAll(keys);
    },
    isCurrent: () => true,
  });
  assert.deepEqual(sent, ['device-1', 'device-3']);
  assert.equal(outcome.carried, 2);
  assert.deepEqual(outcome.rejected, []);
  assert.deepEqual(outcome.failed, [{ item: held(3)[1], error: native }]);
  assert.deepEqual(left(devices), ['device-2']);
});

test('整批請求失敗時錯誤原樣放在回傳的 error，帳本一把也不少', async (t) => {
  const devices = ledger(t, held(2));
  const offline = Object.assign(new Error('Connection unavailable'), { code: 'offline', local: true });
  const outcome = await devices.carryInstallationKeys({
    account: 'account',
    deviceKey,
    upload: async () => {
      throw offline;
    },
    isCurrent: () => true,
  });
  assert.equal(outcome.error, offline);
  assert.equal(outcome.carried, 0);
  assert.deepEqual(left(devices), ['device-1', 'device-2']);
});

test('後面一批失敗：前面幾批已經生效的 carried、rejected 照樣交回，後面那一批的錯誤原樣帶出、留在帳本', async (t) => {
  const devices = ledger(t, held(21));
  const refused = Object.assign(new Error('TypeError: crashed'), { code: 502, reason: '' });
  let uploads = 0;
  const outcome = await devices.carryInstallationKeys({
    account: 'account',
    deviceKey,
    upload: async (keys) => {
      if (++uploads === 2) throw refused;
      return {
        uploaded: keys.slice(1).map((key) => key.deviceUUID.toUpperCase()),
        rejected: [{ deviceUUID: 'DEVICE-1', ...mismatch }],
        failed: [],
      };
    },
    isCurrent: () => true,
  });
  assert.equal(outcome.carried, 19);
  assert.deepEqual(outcome.rejected, [{ item: held(1)[0], error: mismatch }]);
  assert.equal(outcome.error, refused);
  assert.deepEqual([outcome.error.code, outcome.error.reason, outcome.error.message], [502, '', 'TypeError: crashed']);
  assert.deepEqual(left(devices), ['device-21']);
});

test('超過 20 把分批上傳，不同來源身份各自上傳，帳號自己的列不送', async (t) => {
  const devices = ledger(t, [...held(45), ...held(1, 'other-installation'), ...held(1, 'account')]);
  const batches = [];
  const outcome = await devices.carryInstallationKeys({
    account: 'account',
    deviceKey,
    upload: async (keys, source) => {
      batches.push([keys.length, source]);
      return acceptAll(keys);
    },
    isCurrent: () => true,
  });
  assert.deepEqual(batches, [
    [20, 'installation'],
    [20, 'installation'],
    [5, 'installation'],
    [1, 'other-installation'],
  ]);
  assert.equal(outcome.carried, 46);
  assert.deepEqual(
    devices.guestDevices().map((item) => item.subUUID),
    ['account']
  );
});

test('帳本裡帶著其他欄位的列照樣搬', async (t) => {
  const devices = ledger(t, [{ ...held(1)[0], target: 'someone' }]);
  const outcome = await devices.carryInstallationKeys({
    account: 'account',
    deviceKey,
    upload: acceptAll,
    isCurrent: () => true,
  });
  assert.equal(outcome.carried, 1);
  assert.deepEqual(left(devices), []);
});

test('登入狀態改變後立即停止，不再取鑰匙也不再上傳', async (t) => {
  const devices = ledger(t, held(25));
  let uploads = 0;
  const outcome = await devices.carryInstallationKeys({
    account: 'account',
    deviceKey,
    upload: async (keys) => {
      uploads++;
      return acceptAll(keys);
    },
    isCurrent: () => uploads === 0,
  });
  assert.equal(uploads, 1);
  assert.equal(outcome.carried, 20);
  assert.equal(left(devices).length, 5);
});

test('未登入時以雲端清單取代同一身份的列，其他身份的列不動', (t) => {
  const devices = ledger(t, [...held(2), ...held(1, 'other-installation')]);
  devices.rememberGuestDevices('installation', [
    {
      subUUID: 'installation',
      deviceUUID: 'device-2',
      deviceName: 'Renamed',
      keyLevel: 0,
      orderKey: 9,
      secretKey: 'x',
    },
    { subUUID: 'elsewhere', deviceUUID: 'device-9' },
  ]);
  assert.deepEqual(devices.guestDevices(), [
    held(1, 'other-installation')[0],
    { subUUID: 'installation', deviceUUID: 'device-2', deviceName: 'Renamed', keyLevel: 0, orderKey: 9 },
  ]);
  devices.rememberGuestDevice('installation', { deviceUUID: 'device-3', deviceName: 'New', keyLevel: 0, orderKey: 1 });
  devices.rememberGuestDevice('installation', {
    deviceUUID: 'device-3',
    deviceName: 'Again',
    keyLevel: 0,
    orderKey: 1,
  });
  devices.forgetGuestDevice({ subUUID: 'installation', deviceUUID: 'device-2' });
  assert.deepEqual(
    devices.guestDevices().map((item) => [item.subUUID, item.deviceUUID, item.deviceName]),
    [
      ['other-installation', 'device-1', 'Door 1'],
      ['installation', 'device-3', 'New'],
    ]
  );
});

test('雲端確認未登入的安裝沒有裝置後才記得，有了裝置或登入就作廢', (t) => {
  const devices = ledger(t, []);
  assert.equal(devices.guestHadNoDevices(), false);
  devices.rememberGuestDevices(undefined, []);
  assert.equal(devices.guestHadNoDevices(), false);
  devices.rememberGuestDevices('installation', []);
  assert.equal(devices.guestHadNoDevices(), true);
  devices.rememberGuestDevices('installation', held(1));
  assert.equal(devices.guestHadNoDevices(), false);
  devices.rememberGuestDevices('installation', []);
  devices.forgetGuestEmpty();
  assert.equal(devices.guestHadNoDevices(), false);
});
