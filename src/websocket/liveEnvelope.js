/* 雲端主動推送的信封 { action: 'biz3Live', request, run, reply }：資料變了，雲端替這條連線重跑原請求，把新回包推過來。
   unwrapLive 拆成原請求的回包，附上 liveRequest（原請求送出時的字串），之後走一般回包的路。
   一次重跑的回包可以分成好幾個信封（分頁送的清單：每一頁一個，最後是原請求的回包），編號相同、依序送來。
   runs 記每個請求已套用到第幾次重跑（一條連線一份）；比已套用的舊就回 null，晚到的舊資料不蓋掉新的。 */
export function unwrapLive(runs, envelope) {
  if (!(envelope.run >= (runs.get(envelope.request) ?? 0))) return null;
  runs.set(envelope.request, envelope.run);
  return { ...envelope.reply, liveRequest: envelope.request };
}

/* 裝不進一則訊息（API Gateway 一則上限 128KB）的信封，雲端切成幾片 { action: 'biz3LivePiece', id, index, count, text } 依序送來：
   各片的 text 依序接起來，逐字就是那個信封。joinPieces 收齊 count 片就回信封，之後和一則送來的信封走同一條路；還沒收齊回 null。
   pieces 記每個 id 已收到的各片（一條連線一份）。index 0 一律從頭收；接不上前一片的（雲端那次推送半途停了）整份不要。 */
export function joinPieces(pieces, piece) {
  const texts = piece.index === 0 ? [] : pieces.get(piece.id);
  pieces.delete(piece.id);
  if (texts?.length !== piece.index) return null;
  texts.push(piece.text);
  if (texts.length === piece.count) return JSON.parse(texts.join(''));
  pieces.set(piece.id, texts);
  return null;
}

/* 分頁送來的清單（第 1 頁換掉整份，其餘接在後面）同時可能有兩個來源在送同一份：
   自己發的請求的回包（source 為空字串）與雲端推送的重跑（source = liveRequest），或兩個不同請求的重跑。
   firstPages 記每份清單（key）的第 1 頁是誰送的；別的來源的後續頁不收，否則兩邊交錯會把同一頁接兩次。 */
export function fromFirstPageSource(firstPages, key, page, source) {
  if (page === 1) firstPages.set(key, source);
  return firstPages.get(key) === source;
}
