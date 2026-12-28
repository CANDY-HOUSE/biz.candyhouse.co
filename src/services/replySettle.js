/* 回包對上哪一筆等待中的請求、算不算要提示的失敗（hooks/useCallbacks 的 settleReply 用）。
   本地合成的失敗回包按請求物件對；雲端回包按 action + op + requestId 對，對上的那筆從 pending 取走。
   雲端主動推送的回包（帶 liveRequest，見 websocket/liveEnvelope）不是誰在等的結果：不對任何請求、不算失敗，
   推送的資料交給常駐讀取的 callback（下面的 createStandingReads），或由各 op 自己的訊息處理收。 */
export function settle(pending, reply) {
  if (reply.liveRequest) return { entry: null, failed: false };
  const index = pending.findIndex((entry) =>
    reply.local
      ? entry.message === reply.request
      : entry.message.action === reply.action &&
        entry.message.op === reply.op &&
        (entry.message.requestId ?? null) === (reply.requestId ?? null)
  );
  return { entry: index === -1 ? null : pending.splice(index, 1)[0], failed: reply.success === false };
}

/* 常駐讀取（standing read）：內容固定的讀取請求。雲端把它記成訂閱，資料變了就重跑、把新回包推過來（帶 liveRequest = 原請求送出時的字串）。
   每種讀取（action + op）只認最後送出的那一筆：換了組織、換了群組之後，先前那一筆的推送不再收。
   請求層（hooks/useCallbacks 的 read）記這一份，各 hook 不自己記。
   sent(message, callback)：送出時記下。
   stale(reply, op)：推送的回包該不該丟：讀取失敗的、不是現在這一筆的。分頁送的清單每一頁的 op 與原請求不同，op 傳原請求的。
                     不是推送的一律 false。
   callback(reply)：該收的推送交給哪個 callback（原請求自己的回包才有）；其餘回 undefined。
   雲端的訂閱記在連線上，連線沒了訂閱就沒了，換了連線要把記下的讀取重送一次，推送才會繼續來：
   lost(unsent)：記下的讀取裡 unsent(message) 為真的沒有送達現在這條連線，要重送。連線沒了（還在排隊、連上後才送出的不算）、
                 本地失敗（離線、逾時、送不出去）的那一筆，都只在這裡記。
   resend(send)：換了連線。要重送的逐筆交給 send(message, callback)。
   clear()：登出。記下的全部作廢。 */
export function createStandingReads() {
  const last = new Map();
  const key = (action, op) => `${action} ${op}`;
  const stale = (reply, op = reply.op) =>
    Boolean(reply.liveRequest) &&
    (reply.success === false || last.get(key(reply.action, op))?.text !== reply.liveRequest);
  return {
    sent: (message, callback) =>
      last.set(key(message.action, message.op), { message, text: JSON.stringify(message), callback }),
    stale,
    callback: (reply) =>
      reply.liveRequest && !stale(reply) ? last.get(key(reply.action, reply.op)).callback : undefined,
    lost: (unsent) =>
      last.forEach((read) => {
        if (unsent(read.message)) read.lost = true;
      }),
    resend: (send) =>
      [...last.values()].filter((read) => read.lost).forEach((read) => send(read.message, read.callback)),
    clear: () => last.clear(),
  };
}
