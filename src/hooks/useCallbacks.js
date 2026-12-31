import { useCallback, useEffect, useRef, useState } from 'react';
import WebSocketManager, { readGuard } from '@/websocket/WebSocketManager.ts';
import { localFailure, reportFailure, reportUnlessTold } from '@/services/operationFailure';
import { createStandingReads, settle, waitsFor } from '@/services/replySettle';

const REPLY_TIMEOUT_MS = 30000;

/* 背景請求：不是使用者下的操作（換了連線後常駐讀取的重送），失敗時不提示。
   inBackground(run) 執行 run 的當下發出的請求都算；沒帶 callback 的也記下來等回包，雲端回的失敗才對得上。回傳 run 的回傳值（read 的 release）。 */
let background = false;
const quiet = new WeakSet();
export const inBackground = (run) => {
  background = true;
  try {
    return run();
  } finally {
    background = false;
  }
};

/* 元件給的 apply 接成 read 的 callback（元件層的常駐讀取：api/useMarket、api/useIrWork）：
   signal 中止後（元件卸載、重新讀取）不再交；apply 拋出的例外（async 的也算）照 settleReply 的方式回報。 */
export const untilAborted = (apply, signal, logScope) => (reply) => {
  if (signal?.aborted) return;
  (async () => apply(reply))().catch((error) => reportFailure(logScope, error));
};

/* 接口层（src/api）发请求、收回包的统一出口。任何请求都有结果：成功、云端回的失败，或本地合成的失败回包
 * （success: false、local: true，code 为 offline / timeout / no_company 等），三者走同一条路回到 settleReply。
 *
 * 發請求只有三個函式，每一個呼叫處用哪一個就是宣告這一筆是什麼（提交時 tools/check-reads.mjs 檢查，見 AGENTS.md）：
 * read(message, callback, parts, each)：讀資料。常駐讀取：雲端記成訂閱，資料變了重跑同一個請求、把新回包推過來，畫面自己更新。讀取一律先用它。
 * once(message, callback, options)：只問一次的讀取。雲端對這一筆不留訂閱（雲端宣告了 once()、資料不在資料表裡、那條路由還沒接上 live()），
 *   或畫面只要當下這一次的結果（匯出、往下翻的舊頁）。同一行或緊挨著的上一行要用註解寫「只問一次：原因」；
 *   等雲端接上就該改成 read 的寫「只問一次（Live: todo）：原因」，檢查每次報出筆數。
 * write(message, callback, options)：改資料、下指令。
 * 不經這個 hook、自己對回包的那幾層用 hooks/useWebSocket 的 sendOnce / sendWrite，宣告與規則相同；常駐讀取只有這裡的 read。
 * once 與 write 送法相同：发送；发不出去（code 是 WebSocketManager 给的原因，没有就是 offline）、带 callback 而 30 秒内没有回包，都合成失败回包。
 * read 和它們一樣發送、一樣回到 callback；之後資料變了，雲端重跑同一個請求推過來的回包（services/replySettle 的 createStandingReads）也由 settleReply
 *   交給同一個 callback（reply.liveRequest 有值的就是推送）。推送不結算等待中的請求、不提示失敗；讀取失敗的、換了組織或群組之前那一筆的不收。
 *   callback 收到的順序：先是畫面自己這一次讀取的回包（成功或失敗），之後每一個都是整份新資料（推送、換了連線後重送的回包）。
 *   畫面照最後收到的那一個回包顯示就對。雲端答過（成功或失敗）的讀取，重送沒送達（又斷線、逾時）不交給任何人，下一條連線再送：
 *   雲端最後給的那一個回包不會被本地的失敗蓋掉。雲端還沒答過的，重送沒送達照樣合成失敗回包（背景請求，不提示），畫面不會一直等。
 *   重送後雲端回的失敗（例如權限被拿掉）是回包，照常交出去。
 *   callback 可以不給：回包只由該 action 的訊息處理收時，用 stalePush 判斷推送收不收。
 *   parts：雲端把這一筆請求拆成幾份、各份各自訂閱時（live 層的 part：清單裡每台裝置一份，哪一台變了只重跑、只推那一台），
 *   給各份的請求。請求還是只送 message 這一筆；推送帶的是那一份的原文，是其中任何一份的都收。沒拆的不用給。
 *   each：同一種讀取同時看好幾個對象（畫面上每台門鈴各一筆設定）時給 true：內容不同的各自常駐、互不取代（見 createStandingReads 的 sent）。
 *   回傳 release()：畫面不看了（元件卸載、換了對象）就呼叫，之後的推送不收、換了連線不重送。元件給的 callback 一定要還；
 *   雲端沒有退訂，那邊的訂閱留到連線結束。
 *   雲端的訂閱記在連線上：換了連線，沒有送達新連線的常駐讀取（連線沒了之前送的、本地失敗的）在這裡各重送一次（背景請求），
 *   各 hook 不用自己重讀。
 *   雲端記成訂閱的請求沒用 read 送，開發環境收到回包時主控台會報錯、寫明是哪個 op（services/replySettle 的 createReadGuard）。
 * stalePush(reply, op)：這個推送的回包該丟（見 createStandingReads 的 stale）。分頁送的清單，每一頁用原請求的 op 問。
 * refuse(message, callback, code)：条件不够、根本不发的请求，同样合成失败回包，不让页面一直等。
 * cancel(message)：不再需要結果的請求整筆撤銷，之後不會有回包。
 * awaits(reply)：這個回包是不是這裡還在等的請求的（換了連線後重送的常駐讀取也算）。同一個 hook 掛在好幾個畫面上、
 *   雲端回包每一份都收到時，用它認出是不是自己發的那一筆（api/useRemoteCtrl）。
 * settleReply(reply, logScope, msg)：收到回包时调用。回包寫明答的是哪個請求（reply.request，live 層包著的函式都有）就照請求原文
 *   匹配 callback；沒寫的按 action + op + requestId，同樣的好幾筆按发送顺序。失败而 callback 没有自己提示的，按标准格式「句子 (code 原因)」提示，句子默认是
 *   通用的「操作失败」，要更具体就传 msg（已翻译）。返回是否有 callback 接了。
 *   對哪一筆、算不算失敗由 services/replySettle 決定：雲端主動推送的回包（帶 liveRequest）不碰 pending、不提示失敗。 */
export const useCallbacks = () => {
  const pending = useRef([]);
  const own = useRef(new WeakSet());
  const [standing] = useState(createStandingReads);

  useEffect(
    () => () => {
      pending.current.forEach((entry) => clearTimeout(entry.timer));
    },
    []
  );

  // 不再需要結果的請求（換帳號）：撤掉計時器與 callback，還沒送出的也不送。
  const cancel = useCallback((message) => {
    const index = pending.current.findIndex((entry) => entry.message === message);
    if (index !== -1) clearTimeout(pending.current.splice(index, 1)[0].timer);
    WebSocketManager.dropQueued(message);
  }, []);

  // 本地失敗的請求沒有送達這條連線：是常駐讀取的話記成要重送，下一條連線補送。
  // 雲端答過的常駐讀取，畫面照雲端最後給的那一個回包顯示：這一次沒送達就整筆撤銷，不合成失敗回包。
  // 還沒答過的（畫面什麼都沒收到）和其他請求一樣合成失敗回包。
  const fail = useCallback(
    (message, code) => {
      standing.lost((sent) => sent === message);
      if (standing.answered(message)) cancel(message);
      else queueMicrotask(() => WebSocketManager.deliverLocal(localFailure(message, code)));
    },
    [standing, cancel]
  );

  // 连接断了，已经发出去的请求不会再有回包：当场按 offline 结算，不留到下一条同名请求的回包来时被错配。
  // 登出時是自己關的連線，不是連不上：沒人再等這些結果，整批撤銷，不報失敗。
  useEffect(
    () =>
      WebSocketManager.onSocketLost((signedOut) => {
        if (signedOut) {
          pending.current.forEach((entry) => clearTimeout(entry.timer));
          pending.current = [];
          standing.clear();
          return;
        }
        standing.lost((message) => !WebSocketManager.isQueued(message));
        pending.current
          .filter((entry) => entry.timer && !WebSocketManager.isQueued(entry.message))
          .forEach((entry) => {
            clearTimeout(entry.timer);
            entry.timer = null;
            fail(entry.message, 'offline');
          });
      }),
    [fail, standing]
  );

  const awaits = useCallback((reply) => pending.current.some(waitsFor(reply)), []);

  const send = useCallback(
    (message, callback, { allowQueue = true, timeoutMs = REPLY_TIMEOUT_MS } = {}) => {
      own.current.add(message);
      const tracked = typeof callback === 'function';
      if (background) quiet.add(message);
      if (tracked || background) {
        const timer = setTimeout(() => {
          WebSocketManager.dropQueued(message);
          fail(message, 'timeout');
        }, timeoutMs);
        pending.current.push({ message, callback, timer });
      }
      WebSocketManager.sendMessage(message, allowQueue, tracked).catch((error) =>
        fail(message, error.code ?? 'offline')
      );
    },
    [fail]
  );

  const read = useCallback(
    (message, callback, parts, each) => {
      readGuard?.read(message, parts);
      send(message, callback);
      standing.sent(message, callback, parts, each);
      return () => standing.drop(message);
    },
    [standing, send]
  );

  useEffect(
    () => WebSocketManager.onConnectionIdChange(() => inBackground(() => standing.resend(read))),
    [standing, read]
  );

  const refuse = useCallback(
    (message, callback, code) => {
      own.current.add(message);
      if (typeof callback === 'function') pending.current.push({ message, callback });
      fail(message, code);
    },
    [fail]
  );

  const settleReply = useCallback(
    (reply, logScope, msg) => {
      if (reply.local && !own.current.has(reply.request)) return false;
      const { entry, failed } = settle(pending.current, reply);
      clearTimeout(entry?.timer);
      const callback = entry ? entry.callback : standing.callback(reply);
      standing.answer(reply, entry?.message);
      const run = () => {
        try {
          callback?.(reply);
        } catch (error) {
          reportFailure(logScope, error);
        }
      };
      if (failed && !quiet.has(reply.local ? reply.request : entry?.message))
        reportUnlessTold(run, logScope, reply, msg);
      else run();
      return !!entry;
    },
    [standing]
  );

  return { read, once: send, write: send, stalePush: standing.stale, refuse, cancel, awaits, settleReply };
};
