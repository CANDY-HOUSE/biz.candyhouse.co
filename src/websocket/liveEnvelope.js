/* 雲端主動推送的信封 { action: 'biz3Live', request, run, reply }：資料變了，雲端替這條連線重跑原請求，把新回包推過來。
   unwrapLive 拆成原請求的回包，附上 liveRequest（原請求送出時的字串），之後走一般回包的路。
   runs 記每個請求已套用到第幾次重跑（一條連線一份）；不比已套用的新就回 null，晚到的舊資料不蓋掉新的。 */
export function unwrapLive(runs, envelope) {
  if (!(envelope.run > (runs.get(envelope.request) ?? 0))) return null;
  runs.set(envelope.request, envelope.run);
  return { ...envelope.reply, liveRequest: envelope.request };
}
