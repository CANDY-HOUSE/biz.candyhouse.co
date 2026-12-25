import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCoordinates } from '../src/services/mapSearch.js';

const tokyo = { latitude: 35.6812, longitude: 139.7671 };

test('緯度在前的一對十進位數是座標：逗號、空白、頓號分開都可以', () => {
  for (const text of [
    '35.6812,139.7671',
    '35.6812, 139.7671',
    '35.6812 139.7671',
    '  35.6812 ,  139.7671  ',
    '35.6812、139.7671',
    '35.6812\t139.7671',
    '+35.6812, +139.7671',
    '35.6812°, 139.7671°',
  ])
    assert.deepEqual(parseCoordinates(text), tokyo, text);
  assert.deepEqual(parseCoordinates('-33.8568, 151.2153'), { latitude: -33.8568, longitude: 151.2153 });
  assert.deepEqual(parseCoordinates('40.7128, -74.0060'), { latitude: 40.7128, longitude: -74.006 });
  assert.deepEqual(parseCoordinates('90.0, -180.0'), { latitude: 90, longitude: -180 });
  assert.deepEqual(parseCoordinates('0.0 0.0'), { latitude: 0, longitude: 0 });
});

test('全形的數字、小數點、逗號、空白和負號也算', () => {
  assert.deepEqual(parseCoordinates('３５．６８１２，１３９．７６７１'), tokyo);
  assert.deepEqual(parseCoordinates('３５．６８１２　１３９．７６７１'), tokyo);
  assert.deepEqual(parseCoordinates('－３３．８５６８、１５１．２１５３'), { latitude: -33.8568, longitude: 151.2153 });
});

test('沒有小數點的數字是在找裝置名稱，不是座標', () => {
  for (const text of ['10 20', '10, 20', '35, 139', '35.6812 139', '35 139.7671', '１０　２０'])
    assert.equal(parseCoordinates(text), null, text);
});

test('超出範圍、不完整、帶別的字的都不是座標', () => {
  for (const text of [
    '',
    '   ',
    '35.6812',
    '35.6812,',
    '35.6812, 139.',
    '.5, .5',
    '90.1, 139.7671',
    '-90.1, 0.0',
    '35.6812, 180.1',
    '139.7671, 35.6812, 1.0',
    '35.6812 N, 139.7671 E',
    'N35.6812 E139.7671',
    '35°40\'52.3"N 139°46\'01.6"E',
    '35.6812;139.7671',
    '35.6812,,139.7671',
    '35.6812139.7671',
    '1e1.5, 2.5',
    '東京都千代田区丸の内1-9-1',
    'Sesame 5.1 2.4',
    'https://maps.example.com/@35.6812,139.7671',
  ])
    assert.equal(parseCoordinates(text), null, text);
});
