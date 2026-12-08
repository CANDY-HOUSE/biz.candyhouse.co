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

const waiting = new Set();

// 云端拒绝转发的回包不带设备 UUID，进不了按设备登记的位置：等这个 op 的 iotRequest 都按这条失败结算。
export const rejectIotRequests = (op, reply) => {
  [...waiting].filter((entry) => entry.op === op).forEach((entry) => entry.fail(reply));
};

/* 发一条设备指令并等这台设备对同一个 op 的回复。发不出去按原因 reject；timeoutMs 内没有回复按
 * 「没有收到回复」reject（local + code: timeout，failureMessage 会配上对应的句子）。
 * 回复的 UUID 是哪台设备（目标设备还是 Hub）由指令决定，deviceUUID 要传回复里带的那一个。 */
export function iotRequest(op, deviceUUID, send, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let timer;
    const settle = () => {
      clearTimeout(timer);
      off();
      waiting.delete(entry);
    };
    const off = registerIotCallback(
      op,
      (_uuid, data) => {
        settle();
        resolve(data);
      },
      deviceUUID
    );
    const fail = (error) => {
      settle();
      reject(error);
    };
    const entry = { op, fail };
    waiting.add(entry);
    timer = setTimeout(() => fail(Object.assign(new Error(''), { code: 'timeout', local: true })), timeoutMs);
    Promise.resolve().then(send).catch(fail);
  });
}
