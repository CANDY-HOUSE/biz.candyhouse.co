import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAssistant } from './load-assistant.mjs';

const { isGuestKey, lockCommandAuth, signCommand } = loadAssistant('src/services/commandSign.js', {
  '@/utils/Cmac': { Cmac: { cmacTime: async () => 'a1b2c3d4' } },
});
const guestKey = '0000000000000000abcdef0123456789';
const deviceKey = '2b7e151628aed2a6abf7158809cf4f3c';

test('访客钥匙不在本地签网关指令', async () => {
  await assert.rejects(signCommand(guestKey), { code: 'guest_key', local: true });
  assert.equal(await signCommand(deviceKey), 'a1b2c3d4');
});

test('开关锁时访客钥匙只提交编号，由云端决定并代签', async () => {
  assert.deepEqual(await lockCommandAuth(guestKey), { guestKeyId: guestKey });
  assert.deepEqual(await lockCommandAuth(deviceKey), { sign: 'a1b2c3d4' });
});

test('没有密钥和全 0 占位不算访客钥匙', () => {
  assert.equal(isGuestKey(guestKey), true);
  [deviceKey, '0'.repeat(32), '', undefined].forEach((key) => assert.equal(isGuestKey(key), false));
});
