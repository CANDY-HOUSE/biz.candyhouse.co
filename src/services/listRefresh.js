// 比云端函数的超时略长：过了这个时间就当作不会有回包。
const REPLY_TIMEOUT_MS = 16000;

/**
 * 同一份清单同时只有一个请求：在途期间再要，合并成回包后的一次，保证读得到之后的变更。
 * @param {(message: object) => void} send 发出请求
 * @param {(message: object) => boolean} isQueued 请求是否还在断线队列里、没有真正发出
 */
export function createListRefresh(send, isQueued) {
  let active = null;
  let again = false;
  let timer = null;

  const reset = () => {
    clearTimeout(timer);
    active = null;
    again = false;
  };
  const request = (message) => {
    if (active?.companyID === message.companyID) {
      if (!isQueued(active)) again = true;
      return;
    }
    reset();
    active = message;
    timer = setTimeout(expire, REPLY_TIMEOUT_MS);
    send(message);
  };
  const settle = () => {
    const next = again ? { ...active } : null;
    reset();
    if (next) request(next);
  };
  const expire = () => {
    if (isQueued(active)) timer = setTimeout(expire, REPLY_TIMEOUT_MS);
    else settle();
  };

  return {
    request,
    settle,
    pending: () => active !== null,
    /** 连接断开或换了账号，已发出的不会有回包；还在排队的会在连上后发出。 */
    lost() {
      if (active && !isQueued(active)) reset();
    },
  };
}
