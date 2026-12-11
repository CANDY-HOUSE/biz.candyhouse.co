// 设备（经 Hub / 云端）回复的监听。每个 op 一个位置；带 deviceUUID 登记的只收这台设备的回复，
// 同一个 op 上可以同时有「某台设备的」和「不分设备的」监听，回复到达时两者都会收到。
const iotCallbackRegistry = {};

const slot = (op, deviceUUID) => (deviceUUID ? `${op}|${String(deviceUUID).toUpperCase()}` : String(op));

export const unregisterIotCallback = (op, deviceUUID) => {
  delete iotCallbackRegistry[slot(op, deviceUUID)];
};

// 返回取消登记的函数；只取消自己登记的那一个，不会误删后来登记的。
export const registerIotCallback = (op, callback, deviceUUID) => {
  const key = slot(op, deviceUUID);
  iotCallbackRegistry[key] = callback;
  return () => {
    if (iotCallbackRegistry[key] === callback) delete iotCallbackRegistry[key];
  };
};

export const getIotCallbacks = (op, deviceUUID) =>
  [deviceUUID && iotCallbackRegistry[slot(op, deviceUUID)], iotCallbackRegistry[slot(op)]].filter(Boolean);

// 没收到回复、数量没变这类本地判出来的失败：failureMessage 按 code 配句子
export const localError = (code) => Object.assign(new Error(''), { code, local: true });
// 等设备回复的时限
export const REPLY_TIMEOUT = 10000;

const waiting = new Set();

// 云端拒绝转发的回包不带设备 UUID，进不了按设备登记的位置，op 是发出去的那个：发了这个 op 在等的 iotRequest 都按这条失败结算。
export const rejectIotRequests = (op, reply) => {
  [...waiting].filter((entry) => entry.sentOp === op).forEach((entry) => entry.fail(reply));
};

/* 发一条设备指令并等这台设备对同一个 op 的回复。发不出去按原因 reject；timeoutMs 内没有回复按
 * 「没有收到回复」reject（local + code: timeout，failureMessage 会配上对应的句子）。
 * 回复的 UUID 是哪台设备（目标设备还是 Hub）由指令决定，deviceUUID 要传回复里带的那一个。
 * sentOp：发出去的指令和等的回复不是同一个 op 时，发出去的那个。 */
export function iotRequest(op, deviceUUID, send, timeoutMs = REPLY_TIMEOUT, sentOp = op) {
  return new Promise((resolve, reject) => {
    let timer;
    const settle = () => {
      clearTimeout(timer);
      off();
      waiting.delete(entry);
    };
    const off = registerIotCallback(
      op,
      (uuid, data) => {
        // 不带设备的失败回包是云端拒绝转发（不分设备地等时会直接收到）：和 rejectIotRequests 一样按失败结算
        if (!uuid && data?.success === false) return fail(data);
        settle();
        resolve(data);
      },
      deviceUUID
    );
    const fail = (error) => {
      settle();
      reject(error);
    };
    const entry = { sentOp, fail };
    waiting.add(entry);
    timer = setTimeout(() => fail(localError('timeout')), timeoutMs);
    Promise.resolve().then(send).catch(fail);
  });
}
