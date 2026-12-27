/* 回包對上哪一筆等待中的請求、算不算要提示的失敗（hooks/useCallbacks 的 settleReply 用）。
   本地合成的失敗回包按請求物件對；雲端回包按 action + op + requestId 對，對上的那筆從 pending 取走。
   雲端主動推送的回包（帶 liveRequest，見 websocket/liveEnvelope）不是誰在等的結果：不對任何請求、不算失敗，
   畫面只從各 op 自己的訊息處理收到推送的資料。 */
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
