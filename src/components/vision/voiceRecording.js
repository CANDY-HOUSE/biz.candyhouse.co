/* 录一段自己的声音给门铃用。云端只收 24 kHz、单声道、16 位的 WAV（Face3_qr 的 device/voice.mjs），在这里转好再传 */
const RATE = 24000;
const MIN_SECONDS = 3; /* 再短云端不收 */
export const MAX_SECONDS = 15;
const SILENT = 0.01; /* 最响的地方还不到这么多，就是没录到人声 */

const wavFile = (samples) => {
  const size = samples.length * 2;
  const view = new DataView(new ArrayBuffer(44 + size));
  const text = (offset, value) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); /* PCM */
  view.setUint16(22, 1, true); /* 声道数 */
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, size, true);
  samples.forEach((sample, i) => {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
  });
  return new Blob([view], { type: 'audio/wav' });
};

const problemOf = (samples) => {
  if (samples.length < MIN_SECONDS * RATE) return 'tooShort';
  return samples.every((sample) => Math.abs(sample) < SILENT) ? 'silent' : null;
};

/**
 * 从麦克风录音，到 signal 中止或录满 MAX_SECONDS 为止。录音中每秒调一次 onSeconds（已录的秒数，从 0 起）。
 * 返回 { file, problem }：file 是 WAV；problem 是不能用的原因（tooShort / silent），能用为 null。
 * 还没开始录就中止的（等授权时关了弹窗）返回 null。
 * 回声消除、降噪、自动音量都关掉：它们会改变声音本来的样子。
 */
export async function recordVoice(signal, onSeconds) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  let clock;
  try {
    if (signal.aborted) return null;
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 128000 });
    const recorded = new Promise((resolve, reject) => {
      recorder.ondataavailable = ({ data }) => resolve(data);
      recorder.onerror = ({ error }) => reject(error);
    });
    const stop = () => recorder.state === 'recording' && recorder.stop();
    signal.addEventListener('abort', stop);
    recorder.start();
    let seconds = 0;
    onSeconds(seconds);
    clock = setInterval(() => {
      seconds += 1;
      onSeconds(seconds);
      if (seconds >= MAX_SECONDS) stop();
    }, 1000);
    const data = await (await recorded).arrayBuffer();
    const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(data);
    const samples = audio.getChannelData(0);
    return { file: wavFile(samples), problem: problemOf(samples) };
  } finally {
    clearInterval(clock);
    stream.getTracks().forEach((track) => track.stop());
  }
}
