const sameId = (message, reply) => (message.requestId ?? null) === (reply.requestId ?? null);
const text = JSON.stringify;

/* 雲端的回包答的是不是這個請求。live 層包著的函式，回包寫明答的是哪個請求（reply.request = 請求送出時的字串，
   和推送的 liveRequest 是同一個字串）：照原文認，同一個 op 同時發了好幾筆也不會對錯，回包丟了、先後反了都一樣。
   分頁送的清單每一頁也帶同一個 request，op 與原請求不同，不算答了。
   沒寫的（不在 live 層上的函式、丟例外的）照 action + op + requestId 認，同樣的好幾筆照送出的先後。 */
const answers = (reply, message) =>
  message.action === reply.action &&
  message.op === reply.op &&
  (typeof reply.request === 'string' ? text(message) === reply.request : sameId(message, reply));

/* 回包對上哪一筆等待中的請求、算不算要提示的失敗（hooks/useCallbacks 的 settleReply 用）。
   本地合成的失敗回包按請求物件對；雲端回包照 answers 對，對上的那筆從 pending 取走。
   雲端主動推送的回包（帶 liveRequest，見 websocket/liveEnvelope）不是誰在等的結果：不對任何請求、不算失敗，
   推送的資料交給常駐讀取的 callback（下面的 createStandingReads），或由各 op 自己的訊息處理收。
   waitsFor(reply)(entry)：這一筆等待中的請求等的是不是這個回包。 */
export const waitsFor = (reply) => (entry) =>
  reply.local ? entry.message === reply.request : answers(reply, entry.message);

export function settle(pending, reply) {
  if (reply.liveRequest) return { entry: null, failed: false };
  const index = pending.findIndex(waitsFor(reply));
  return { entry: index === -1 ? null : pending.splice(index, 1)[0], failed: reply.success === false };
}

/* 常駐讀取（standing read）：只讀資料的請求。雲端把它記成訂閱，資料變了就重跑、把新回包推過來（帶 liveRequest = 原請求送出時的字串）。
   每種讀取（action + op）只認最後送出的那一筆：換了組織、換了群組之後，先前那一筆的推送不再收。
   請求層（hooks/useCallbacks）記這一份，各 hook 不自己記。
   sent(message, callback, parts, each)：這一筆是常駐讀取（送出時用 read 宣告的）。
                                   parts：雲端把這一筆請求拆成幾份、各份各自訂閱時（live 層的 part，如清單裡每台裝置一份），各份的請求；
                                   推送帶的是那一份的原文（liveRequest），是其中任何一份的都算這一筆的。沒拆的不用給。
                                   each：同一種讀取同時看好幾個對象（畫面上每台門鈴各一筆設定）時給 true：內容不同的各佔一格、互不取代，
                                   內容相同的才算同一筆。這種讀取不看了一定要 drop。
   drop(message)：畫面不看了。現在這一筆的內容和它相同（同一個畫面重讀過也算）就不再記：之後的推送不收、換了連線不重送。
                  雲端沒有退訂：那邊的訂閱留到連線結束。
   stale(reply, op)：推送的回包該不該丟：讀取失敗的、不是現在這一筆（或它拆出的任何一份）的。分頁送的清單每一頁的 op 與原請求不同，op 傳原請求的。
                     不是推送的一律 false。
   callback(reply)：該收的推送交給哪個 callback（原請求自己的回包才有）；其餘回 undefined。
   雲端的訂閱記在連線上，連線沒了訂閱就沒了，換了連線要把記下的讀取重送一次，推送才會繼續來：
   lost(unsent)：記下的讀取裡 unsent(message) 為真的沒有送達現在這條連線，要重送。連線沒了（還在排隊、連上後才送出的不算）、
                 本地失敗（離線、逾時、送不出去）的那一筆，都只在這裡記。
   resend(send)：換了連線。要重送的逐筆交給 send(message, callback, parts, each)。
   answer(reply, message)：雲端的回包（自己這一次的、重送的、推送的，成功或失敗）交給畫面了；message 是對上的那筆等待中的請求，沒有就照
                            回包自己認（推送照 liveRequest，其餘照 answers）。是現在這一筆的就記成答過。
   answered(message)：這一筆讀取沒送達時畫面不需要知道：雲端答過（畫面照舊顯示雲端最後給的那一個回包，留到下一條連線再送），
                      或已經被同一種讀取的下一筆取代、被放掉（畫面看的不再是這一筆）。
                      現在這一筆還沒答過的，畫面什麼都沒收到，沒送達要照實回報。
   clear()：登出。記下的全部作廢。 */
export function createStandingReads() {
  const last = new Map();
  // 每一筆常駐讀取佔的那一格：一般是它那一種（action + op），each 的是它的內容
  const slots = new WeakMap();
  const kind = ({ action, op }) => `${action} ${op}`;
  // 這個推送是記下的哪一筆讀取的：同一種讀取裡，推送的原文是它（或它拆出的任何一份）的那一筆
  const pushed = (reply, op = reply.op) =>
    [...last.values()].find(
      (read) => kind(read.message) === kind({ action: reply.action, op }) && read.pushes.includes(reply.liveRequest)
    );
  const stale = (reply, op) => Boolean(reply.liveRequest) && (reply.success === false || !pushed(reply, op));
  return {
    sent: (message, callback, parts = [message], each = false) => {
      const slot = each ? text(message) : kind(message);
      slots.set(message, slot);
      const now = last.get(slot);
      const answered = now?.message === message && now.answered;
      last.set(slot, { message, callback, parts, each, pushes: parts.map(text), answered });
    },
    drop: (message) => {
      const slot = slots.get(message);
      const now = last.get(slot);
      if (now && text(now.message) === text(message)) last.delete(slot);
    },
    stale,
    callback: (reply) => (reply.liveRequest && !stale(reply) ? pushed(reply).callback : undefined),
    lost: (unsent) =>
      last.forEach((read) => {
        if (unsent(read.message)) read.lost = true;
      }),
    resend: (send) =>
      [...last.values()]
        .filter((read) => read.lost)
        .forEach((read) => send(read.message, read.callback, read.parts, read.each)),
    answer: (reply, message) => {
      if (reply.local || stale(reply)) return;
      const read = message
        ? last.get(slots.get(message))
        : reply.liveRequest
          ? pushed(reply)
          : [...last.values()].find((one) => answers(reply, one.message));
      if (read && (!message || read.message === message)) read.answered = true;
    },
    answered: (message) => {
      const now = last.get(slots.get(message));
      return slots.has(message) && (now?.message !== message || Boolean(now.answered));
    },
    clear: () => last.clear(),
  };
}

/* 開發環境的檢查：雲端記成訂閱的請求有沒有用 read 送（提交時的 tools/check-reads.mjs 看不到雲端，這裡補上）。
   用 once / write 送的只拿到這一次回包，之後資料變了畫面不會自己更新，也沒有任何錯誤。
   雲端的 dev 別名（live 層）在成了訂閱的請求的回包標 live: true（唯讀、讀的表有人通知變更、沒有宣告 once）；
   這裡記用 read 送過的請求，標了卻對不上的就是漏了。同一筆請求用哪一種送，雲端看不出來，所以由頁面比。
   read(message, parts)：這一筆是用 read 送的。parts 是它拆出的各份（見 createStandingReads 的 sent）：雲端各份各自訂閱、
                         推送交給這一筆的 callback，所以畫面之後再用 once 重讀其中一份（剛改完、不等推送）不算漏。
   missed(reply)：這個回包的請求成了訂閱、卻不是用 read 送的、也不是哪一筆 read 拆出的份：回那個請求的「action op」；其餘回 undefined。 */
export function createReadGuard() {
  const reads = new Set();
  return {
    read: (message, parts = []) => [message, ...parts].forEach((one) => reads.add(text(one))),
    missed: (reply) => {
      if (reply.live !== true || reads.has(reply.request)) return undefined;
      const { action, op } = JSON.parse(reply.request);
      return `${action} ${op}`;
    },
  };
}
