import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAssistant } from './load-assistant.mjs';

const { credentialImport, credentialItem } = await loadAssistant('src/services/peripheralSettings.js');

// 按固件的读法拆：[号码长度][号码][名字长度][名字]
function deviceRows(hex) {
  const bytes = Buffer.from(hex, 'hex');
  const rows = [];
  for (let i = 0; i < bytes.length; ) {
    const field = () => bytes.subarray(i + 1, (i += 1 + bytes[i])).toString('hex');
    rows.push({ credentialId: field().toUpperCase(), rawName: field() });
  }
  return rows;
}

for (const [kind, json, ids] of [
  [
    'passcode',
    {
      passcodes: [
        { account: 'app', password: '1234' },
        { account: '清扫的人', password: '5678' },
        { account: '', password: '99' },
      ],
    },
    ['01020304', '05060708', '0909'],
  ],
  [
    'card',
    {
      nfc_cards: [
        { name: 'app', id: '04a1b2c3' },
        { name: '清扫的人', id: '0123456789abcdef0123456789abcdef' },
        { name: '', id: '0a0b0c0d' },
      ],
    },
    ['04A1B2C3', '0123456789ABCDEF0123456789ABCDEF', '0A0B0C0D'],
  ],
]) {
  test(`${kind} import writes name UUIDs to the device and keeps the text for the cloud`, () => {
    const { data, count, names } = credentialImport(kind, JSON.stringify(json));
    const rows = deviceRows(data).map(credentialItem);
    assert.equal(count, 3);
    assert.deepEqual(
      rows.map((row) => row.credentialId),
      ids
    );
    // 每一条都认得出是名字 UUID，互不相同
    assert.equal(new Set(rows.map((row) => row.nameUUID).filter(Boolean)).size, 3);
    assert.deepEqual(names, [
      { credentialId: ids[0], nameUUID: rows[0].nameUUID, name: 'app' },
      { credentialId: ids[1], nameUUID: rows[1].nameUUID, name: '清扫的人' },
    ]);
  });
}
