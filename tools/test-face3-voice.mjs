import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createContext, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MAX_SECONDS, recordVoice } from '../src/components/vision/voiceRecording.js';
import { loadAssistant } from './load-assistant.mjs';

const RATE = 24000;

/* 假的麦克风：录到的就是 samples。calls 记下申请了什么、录了几次、麦克风关了没有 */
function microphone(t, samples) {
  const calls = { asked: null, started: 0, closed: 0 };
  const track = { stop: () => (calls.closed += 1) };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async (constraints) => {
          calls.asked = constraints;
          return { getTracks: () => [track] };
        },
      },
    },
  });
  globalThis.MediaRecorder = class {
    state = 'inactive';
    start() {
      this.state = 'recording';
      calls.started += 1;
    }
    stop() {
      this.state = 'inactive';
      this.ondataavailable({ data: new Blob(['encoded']) });
    }
  };
  globalThis.OfflineAudioContext = class {
    constructor(channels, length, rate) {
      assert.equal(rate, RATE, '解码时就换成云端要的采样率');
    }
    async decodeAudioData() {
      return { getChannelData: () => samples };
    }
  };
  t.mock.timers.enable({ apis: ['setInterval'] });
  return calls;
}
const speech = (seconds) => new Float32Array(RATE * seconds).fill(0.2);
const record = async (seconds = []) => {
  const stop = new AbortController();
  const result = recordVoice(stop.signal, (value) => {
    seconds.push(value);
    if (value === 0) queueMicrotask(() => stop.abort());
  });
  return result;
};

test('录音转成云端认的 WAV：24 kHz、单声道、16 位，录完关掉麦克风', async (t) => {
  const calls = microphone(t, speech(3));
  const { file, problem } = await record();
  assert.equal(problem, null);
  assert.equal(file.type, 'audio/wav');
  /* 与 Face3_qr 的 wavHeader 逐字节相同才收 */
  const header = '52494646a432020057415645666d74201000000001000100c05d000080bb0000020010006461746180320200';
  const bytes = Buffer.from(await file.arrayBuffer());
  assert.equal(bytes.toString('hex', 0, 44), header);
  assert.equal(bytes.length, 44 + 3 * RATE * 2);
  assert.deepEqual(calls.asked.audio, {
    channelCount: 1,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  });
  assert.equal(calls.closed, 1);
});

test('采样按小端 16 位写，超出范围的削到最大，不会绕回去', async (t) => {
  microphone(t, new Float32Array([0, 0.5, -0.5, 1, -1, 1.7, -1.7]));
  const data = Buffer.from(await (await record()).file.arrayBuffer()).subarray(44);
  const samples = Array.from({ length: data.length / 2 }, (_, i) => data.readInt16LE(i * 2));
  assert.deepEqual(samples, [0, 16384, -16383, 32767, -32767, 32767, -32767]);
});

test('太短、没有声音的不能用；很轻的人声可以', async (t) => {
  const problemWith = async (samples) => {
    microphone(t, samples);
    const { problem } = await record();
    t.mock.timers.reset();
    return problem;
  };
  assert.equal(await problemWith(speech(2.9)), 'tooShort');
  assert.equal(await problemWith(new Float32Array(RATE * 8)), 'silent');
  const quiet = new Float32Array(RATE * 8);
  quiet[RATE] = -0.02;
  assert.equal(await problemWith(quiet), null);
});

test('没人按停止，录满就自己停', async (t) => {
  const calls = microphone(t, speech(MAX_SECONDS));
  const seconds = [];
  const result = recordVoice(new AbortController().signal, (value) => seconds.push(value));
  await new Promise(setImmediate);
  t.mock.timers.tick(MAX_SECONDS * 1000);
  assert.equal((await result).problem, null);
  assert.deepEqual(
    seconds,
    Array.from({ length: MAX_SECONDS + 1 }, (_, i) => i)
  );
  assert.equal(calls.closed, 1);
});

test('等授权时弹窗已经关了：不录，麦克风也关掉', async (t) => {
  const calls = microphone(t, speech(3));
  assert.equal(await recordVoice(AbortSignal.abort(), assert.fail), null);
  assert.deepEqual([calls.started, calls.closed], [0, 1]);
});

/* 打开录音的弹窗。controls 按名字记各个控件最近一次的 props；replies 是云端对 voiceDone 的回应，sent 记下发去的文字 */
async function recordSheet(t, replies) {
  const dom = new JSDOM('<div id="root"></div>');
  globalThis.window = dom.window;
  globalThis.document = window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.getElementById('root'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  const controls = {};
  const [sent, failures, takes] = [[], [], []];
  const ok = (data) => ({ success: true, data });
  const operationFailed = (_scope, _error, message) => failures.push(message);
  const control = ({ title, label, children, ...props }) => {
    const name = title ?? label ?? children;
    if (typeof name === 'string') controls[name.replace('face3.voice.', '')] = props;
    return typeof children === 'string' ? null : (children ?? null);
  };
  const gFace3 = {
    getFace3Settings: async () => ok({ voice: 'male', voiceAt: null, canEdit: true }),
    uploadFace3Voice: async () => ok({ at: 5, upload: {} }),
    finishFace3Voice: async (_device, { text }) => {
      sent.push(text);
      return replies.shift();
    },
  };
  const { default: Face3VoiceSetting } = loadAssistant('@/components/vision/Face3VoiceSetting', {
    '@mui/material': { Box: ({ children }) => children ?? null },
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
    '@/components/Sheet': {
      Sheet: control,
      SheetAction: control,
      SheetField: control,
      SheetNote: control,
      SheetLabel: () => null,
    },
    '@/components/biz/CheckTable': { CheckRow: control },
    '@/components/SettingsGroup': { SettingsRow: control },
    '@/context/GlobalContextProvider': { GlobalStateContext: createContext({ gFace3 }) },
    '@/hooks/useFailureToast': { useOperationFailed: () => operationFailed },
    '@/api/useCloudChanges': { useCloudChange: () => {} },
    '@/utils/dateTime': { formatDateTime: String },
    '@/utils/postUpload': { postUpload: async () => {} },
    '@/components/vision/voiceRecording': {
      MAX_SECONDS,
      recordVoice: (_signal, onSeconds) => {
        onSeconds(0);
        return new Promise((done) => takes.push(done));
      },
    },
  });
  /* 开始录音要等录完才结束，所以只等一轮，不等它 */
  const press = (name, event = 'onClick', value) =>
    act(async () => {
      controls[name][event](value);
      await new Promise(setImmediate);
    });
  await act(async () => root.render(createElement(Face3VoiceSetting, { deviceUUID: 'D1' })));
  await press('own');
  const record = async () => {
    await press('start');
    assert.equal(controls.readAloud.readOnly, true, '正在录时不能改要念的话');
    await act(async () => takes.shift()({ file: new Blob(['wav']), problem: null }));
    assert.ok(controls.check, '录好了提醒先听一遍');
  };
  return { controls, sent, failures, record, press };
}
const recorded = { success: true, data: { voice: 'own', voiceAt: 5 } };
const refused = { success: false, code: 400, message: 'text_mismatch' };

test('要念的话没写就用占位的那段', async (t) => {
  const { controls, sent, record, press } = await recordSheet(t, [recorded]);
  assert.deepEqual([controls.readAloud.value, controls.readAloud.placeholder], ['', 'face3.voice.script']);
  await press('readAloud', 'onChange', ' \n');
  await record();
  await press('record', 'onConfirm');
  assert.deepEqual(sent, ['face3.voice.script']);
  assert.equal(controls.own.on, true);
});

test('写了就按写的存；和录音对不上时说明原因，改了文字不用重录', async (t) => {
  const { controls, sent, failures, record, press } = await recordSheet(t, [refused, recorded]);
  await press('readAloud', 'onChange', '你好。');
  await record();
  await press('record', 'onConfirm');
  assert.deepEqual(failures, ['face3.voice.mismatch']);
  await press('readAloud', 'onChange', '你好，我是店长，请进。');
  assert.equal(controls.record.canConfirm, true);
  await press('record', 'onConfirm');
  assert.deepEqual(sent, ['你好。', '你好，我是店长，请进。']);
  assert.equal(controls.own.on, true);
});
