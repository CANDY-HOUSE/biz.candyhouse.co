const sameId = (message, reply) => (message.requestId ?? null) === (reply.requestId ?? null);

/* 回包對上哪一筆等待中的請求、算不算要提示的失敗（hooks/useCallbacks 的 settleReply 用）。
   本地合成的失敗回包按請求物件對；雲端回包按 action + op + requestId 對，對上的那筆從 pending 取走。
   雲端主動推送的回包（帶 liveRequest，見 websocket/liveEnvelope）不是誰在等的結果：不對任何請求、不算失敗，
   推送的資料交給常駐讀取的 callback（下面的 createStandingReads），或由各 op 自己的訊息處理收。
   waitsFor(reply)(entry)：這一筆等待中的請求等的是不是這個回包。 */
export const waitsFor = (reply) => (entry) =>
  reply.local
    ? entry.message === reply.request
    : entry.message.action === reply.action && entry.message.op === reply.op && sameId(entry.message, reply);

export function settle(pending, reply) {
  if (reply.liveRequest) return { entry: null, failed: false };
  const index = pending.findIndex(waitsFor(reply));
  return { entry: index === -1 ? null : pending.splice(index, 1)[0], failed: reply.success === false };
}

/* 常駐讀取（standing read）：只讀資料的請求。雲端把它記成訂閱，資料變了就重跑、把新回包推過來（帶 liveRequest = 原請求送出時的字串）。
   每種讀取（action + op）只認最後送出的那一筆：換了組織、換了群組之後，先前那一筆的推送不再收。
   請求層（hooks/useCallbacks）記這一份，各 hook 不自己記。
   asked(message)：任何請求送出時記下先後。
   sent(message, callback)：這一筆是常駐讀取（送出時用 read 宣告的，或回包標了 live 的）。比現在這一筆早送出的不收：
                            兩筆的回包可能不照送出的先後到。
   drop(message)：畫面不看了。現在這一筆的內容和它相同（同一個畫面重讀過也算）就不再記：之後的推送不收、換了連線不重送。
                  雲端沒有退訂：那邊的訂閱留到連線結束。
   stale(reply, op)：推送的回包該不該丟：讀取失敗的、不是現在這一筆的。分頁送的清單每一頁的 op 與原請求不同，op 傳原請求的。
                     不是推送的一律 false。
   callback(reply)：該收的推送交給哪個 callback（原請求自己的回包才有）；其餘回 undefined。
   雲端的訂閱記在連線上，連線沒了訂閱就沒了，換了連線要把記下的讀取重送一次，推送才會繼續來：
   lost(unsent)：記下的讀取裡 unsent(message) 為真的沒有送達現在這條連線，要重送。連線沒了（還在排隊、連上後才送出的不算）、
                 本地失敗（離線、逾時、送不出去）的那一筆，都只在這裡記。
   resend(send)：換了連線。要重送的逐筆交給 send(message, callback)。
   answer(reply, message)：雲端的回包（自己這一次的、重送的、推送的，成功或失敗）交給畫面了；message 是對上的那筆等待中的請求，沒有就照
                            回包自己認（推送照 liveRequest，其餘照 action + op + requestId）。是現在這一筆的就記成答過。
   answered(message)：這一筆讀取沒送達時畫面不需要知道：雲端答過（畫面照舊顯示雲端最後給的那一個回包，留到下一條連線再送），
                      或已經被同一種讀取的下一筆取代、被放掉（畫面看的不再是這一筆）。
                      現在這一筆還沒答過的，畫面什麼都沒收到，沒送達要照實回報。
   clear()：登出。記下的全部作廢。 */
export function createStandingReads() {
  const last = new Map();
  const order = new WeakMap();
  const reads = new WeakSet();
  let count = 0;
  const key = ({ action, op }) => `${action} ${op}`;
  const stale = (reply, op = reply.op) =>
    Boolean(reply.liveRequest) &&
    (reply.success === false || last.get(key({ action: reply.action, op }))?.text !== reply.liveRequest);
  return {
    asked: (message) => order.set(message, ++count),
    sent: (message, callback) => {
      reads.add(message);
      const now = last.get(key(message));
      if (order.get(now?.message) > order.get(message)) return;
      const answered = now?.message === message && now.answered;
      last.set(key(message), { message, text: JSON.stringify(message), callback, answered });
    },
    drop: (message) => {
      if (last.get(key(message))?.text === JSON.stringify(message)) last.delete(key(message));
    },
    stale,
    callback: (reply) => (reply.liveRequest && !stale(reply) ? last.get(key(reply)).callback : undefined),
    lost: (unsent) =>
      last.forEach((read) => {
        if (unsent(read.message)) read.lost = true;
      }),
    resend: (send) =>
      [...last.values()].filter((read) => read.lost).forEach((read) => send(read.message, read.callback)),
    answer: (reply, message) => {
      const read = last.get(key(reply));
      if (!read || reply.local || stale(reply)) return;
      if (message ? read.message === message : reply.liveRequest || sameId(read.message, reply)) read.answered = true;
    },
    answered: (message) => {
      const now = last.get(key(message));
      return reads.has(message) && (now?.message !== message || Boolean(now.answered));
    },
    clear: () => last.clear(),
  };
}
