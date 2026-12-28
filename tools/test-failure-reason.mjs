import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadAssistant } from './load-assistant.mjs';

const { failureMessage, failureReason, hasReasonSentence, isCloudVerdict } = loadAssistant(
  'src/services/operationFailure.js'
);
// 假的 t：呼叫端給了名稱才印出來；failureMessage 自己填的「這台裝置」（appHome.thisDevice）不印
const t = (key, values) => key + (values?.name && values.name !== 'appHome.thisDevice' ? `<${values.name}>` : '');
const sentences = {
  NO_GATEWAY: 'lockSettings.noGateway',
  GUEST_KEY_BLUETOOTH_ONLY: 'lockSettings.connectBluetooth',
  GUEST_KEY_NOT_FOUND: 'appHome.guestKeyRejected',
  GUEST_KEY_NOT_STARTED: 'appHome.guestKeyNotStarted',
  GUEST_KEY_EXPIRED: 'appHome.guestKeyExpired',
  KEY_MISMATCH: 'appHome.keyTransferMismatch',
  REGISTRATION_INCOMPLETE: 'appHome.registrationIncomplete',
};

test('雲端的原因碼決定句子，括號內帶出狀態碼、原因碼與原文', () => {
  for (const [reason, sentence] of Object.entries(sentences))
    assert.equal(
      failureMessage(t, { success: false, code: 404, reason, message: 'the cloud said so' }),
      `${sentence} (404 ${reason} the cloud said so)`
    );
});

test('原因碼的句子四語都有', () => {
  for (const language of ['ja', 'en', 'zh-CN', 'zh-TW'])
    for (const sentence of Object.values(sentences)) {
      const [namespace, ...path] = sentence.split('.');
      const file = JSON.parse(readFileSync(new URL(`../src/i18n/${language}/${namespace}.json`, import.meta.url)));
      const text = path.reduce((node, key) => node?.[key], file[namespace]);
      assert.equal(typeof text, 'string', `${language} ${sentence}`);
    }
});

test('沒有對應句子的原因碼顯示操作失敗，原因碼與原文照樣帶出', () => {
  assert.equal(
    failureMessage(t, { code: 502, reason: 'SHADOW_READ_FAILED', message: 'ThrottlingException: Rate exceeded' }),
    'lockSettings.failed (502 SHADOW_READ_FAILED ThrottlingException: Rate exceeded)'
  );
});

test('沒有原因碼的回覆顯示操作失敗加狀態碼與原文', () => {
  assert.equal(failureMessage(t, { code: 500, message: 'boom' }), 'lockSettings.failed (500 boom)');
  assert.equal(failureMessage(t, { success: false }), 'lockSettings.failed');
  // 下游當掉時轉送者給的原因碼是空字串：括號內照樣是原文
  assert.equal(
    failureMessage(t, { reason: '', message: 'TypeError: crashed' }, undefined, { name: 'Door' }),
    'lockSettings.failed<Door> (TypeError: crashed)'
  );
});

test('本機原因只認本機的回覆；雲端回覆裡同名的 code 不算', () => {
  assert.equal(failureMessage(t, { code: 'offline', local: true }), 'appHome.networkError (offline)');
  assert.equal(
    failureMessage(t, { code: 'guest_key', local: true, message: 'Guest keys only work over Bluetooth' }),
    'lockSettings.connectBluetooth (guest_key Guest keys only work over Bluetooth)'
  );
  assert.equal(failureMessage(t, { code: 'offline' }), 'lockSettings.failed (offline)');
});

test('句子裡的變數（裝置名稱）交給翻譯', () => {
  assert.equal(
    failureMessage(t, { reason: 'KEY_MISMATCH' }, undefined, { name: 'Door' }),
    'appHome.keyTransferMismatch<Door> (KEY_MISMATCH)'
  );
});

test('呼叫端沒給裝置名稱時，句子用「這台裝置」：真的 i18next 四語都不出現字面的 {{name}}', async () => {
  const { default: i18next } = await import('i18next');
  for (const language of ['ja', 'en', 'zh-CN', 'zh-TW']) {
    const { appHome } = JSON.parse(readFileSync(new URL(`../src/i18n/${language}/appHome.json`, import.meta.url)));
    const i18n = i18next.createInstance();
    await i18n.init({
      lng: language,
      resources: { [language]: { translation: { appHome } } },
      interpolation: { escapeValue: false },
    });
    for (const reason of Object.keys(sentences).filter((code) => sentences[code].startsWith('appHome.')))
      for (const values of [undefined, {}, { name: '' }]) {
        const text = failureMessage(i18n.t, { code: 404, reason }, undefined, values);
        assert.doesNotMatch(text, /\{\{|「」|""/, `${language} ${reason} ${text}`);
      }
    assert.match(failureMessage(i18n.t, { reason: 'KEY_MISMATCH' }, undefined, { name: 'Door' }), /Door/);
    assert.match(failureMessage(i18n.t, { reason: 'KEY_MISMATCH' }), new RegExp(appHome.thisDevice));
  }
});

test('failureReason 依序串起狀態碼、原因碼、原文', () => {
  assert.equal(failureReason({ code: 404, reason: 'NO_GATEWAY', message: 'no gateway' }), '404 NO_GATEWAY no gateway');
  assert.equal(failureReason('raw'), 'raw');
  assert.equal(failureReason({}), true);
});

test('NO_GATEWAY 的句子只講 Hub：不提藍牙（瀏覽器沒有藍牙），不寫型號', () => {
  for (const language of ['ja', 'en', 'zh-CN', 'zh-TW']) {
    const { lockSettings } = JSON.parse(
      readFileSync(new URL(`../src/i18n/${language}/lockSettings.json`, import.meta.url))
    );
    assert.match(lockSettings.noGateway, /Hub/);
    assert.doesNotMatch(lockSettings.noGateway, /Bluetooth|蓝牙|藍牙|Hub ?\d|Wi-?Fi/i);
  }
});

test('訪客鑰匙的原因碼各有自己的句子（帶裝置名稱），過期與未到開始時間不說成「暫時無法連線」', () => {
  const named = (reason) => failureMessage(t, { code: 400, reason, message: 'raw' }, undefined, { name: 'Door' });
  assert.equal(named('GUEST_KEY_NOT_FOUND'), 'appHome.guestKeyRejected<Door> (400 GUEST_KEY_NOT_FOUND raw)');
  assert.equal(named('GUEST_KEY_NOT_STARTED'), 'appHome.guestKeyNotStarted<Door> (400 GUEST_KEY_NOT_STARTED raw)');
  assert.equal(named('GUEST_KEY_EXPIRED'), 'appHome.guestKeyExpired<Door> (400 GUEST_KEY_EXPIRED raw)');
  for (const reason of ['GUEST_KEY_NOT_FOUND', 'GUEST_KEY_NOT_STARTED', 'GUEST_KEY_EXPIRED'])
    assert.equal(hasReasonSentence({ reason }), true);
  // 沒有原因碼、或原因碼沒有句子的（逾時、502）：呼叫端用自己的句子
  assert.equal(hasReasonSentence({ code: 'timeout', local: true }), false);
  assert.equal(hasReasonSentence({ code: 502, reason: 'SIGN_FAILED' }), false);
  assert.equal(hasReasonSentence(undefined), false);
});

test('雲端的定論是 4xx 加原因碼；5xx、沒有原因碼、本機原因都是這一次沒做成', () => {
  assert.equal(isCloudVerdict({ code: 404, reason: 'GUEST_KEY_NOT_FOUND' }), true);
  assert.equal(isCloudVerdict({ code: 500, reason: 'REGISTRATION_INCOMPLETE' }), false);
  assert.equal(isCloudVerdict({ code: 502 }), false);
  assert.equal(isCloudVerdict({ code: 400 }), false);
  assert.equal(isCloudVerdict({ code: 'offline', local: true }), false);
  assert.equal(isCloudVerdict(undefined), false);
});
