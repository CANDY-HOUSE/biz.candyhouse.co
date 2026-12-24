# ai-assistant

右下角悬浮按钮 + 多轮对话面板：用户输入一句话，交给服务端的 AI 按语义调用工具，再显示回复。宽屏是浮在右侧的圆角面板，窄屏是底部面板。面板里还有一层只读的「对话记录」（渠道列表 → 单个渠道或「全部」的消息），宿主提供 `transport.request` 时才显示入口。

颜色只用 MUI 主题的标准色（`background.paper`、`text.*`、`divider`、`action.*`、`primary`），深浅色跟着宿主主题走。

本目录只依赖 React 与 MUI（`@mui/material`、`@mui/icons-material`），**不 import 宿主项目的任何模块**。传输层、文案都由调用方传入，所以整个目录可以原样搬到别的页面或项目。提交前可以这样检查边界：

```bash
grep -nE "from '(\.\./|@/|@[a-z]+/)" src/components/ai-assistant/*.js | grep -v "@mui/"
```

没有输出才算通过。

## 用法

Biz3 宿主将面板绑定到当前账号，页面资料与 WebSocket 账号不符时卸载面板并拒绝旧回包。同一账号重连和切换空间保留对话。服务端仍从连接授权器确定身份。官网与 Biz3 共用错误提示，无法确认请求是否已经执行时提示先核对结果。

```jsx
import AiAssistant from '@/components/ai-assistant';

<AiAssistant transport={transport} labels={labels} onReply={() => refreshList()} />;
```

| prop                  | 说明                                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `transport`           | `{ send, subscribe, prepareUi?, outcome?, conversation?, support?, request? }`，见下文。对象引用要保持稳定（`useMemo`）             |
| `labels`              | 界面文案，见下文「labels」                                                                                                          |
| `links`               | 同一个助手在别处的入口 `[{ platform, href }]`（如 LINE、X 的官方账号），写进欢迎页的说明里，点了在新页面打开；标志见 `platforms.js` |
| `onReply`             | 收到回复后调用，参数是回复的 `data`。用来刷新页面数据                                                                               |
| `maxLength`           | 单条输入上限，缺省 500，与服务端一致                                                                                                |
| `timeoutMs`           | 聊天回覆與介面操作分別計時。每段預設 60000 毫秒，操作含結果說明                                                                     |
| `fabInset`            | 悬浮按钮离底部、离顶部至少多远；初始停在离底部这么远处，可拖动，松手后贴边并记住位置                                                |
| `hidden`              | 暂时不显示（按钮与面板都收起），对话保留；要清空对话就卸载组件                                                                      |
| `initialConversation` | 首次掛載時還原 `{sessionId?, messages, followUp?}` 並展開面板。未指定時使用 `transport.conversation.resume(load())`                 |
| `onFabLayout`         | 回報按鈕中心座標 `{ x, y }`。拖曳或展開時回報 `null`，面板完全滑出後恢復停靠                                                        |

### labels

- 語言與跨站連結用 `lang` 和 `continueBiz(language) => string`。連結優先沿用這一輪的回覆語言，沒有提供標籤時只顯示 Biz3。
- 对话：`open`、`title`、`newChat`、`close`、`placeholder`、`send`、`thinking`、`intro`、`examples: string[]`（还没有对话时列出的示例句，点一句填进输入框，不自动发送）、`alsoOn`（接在 `intro` 后面的半句，如「{LINE}・{X} の DM でも…」：花括号里的渠道换成 `links` 里对应的带标志链接，名称取自 `platforms`）。
- `errors` 依代碼提供共用說明。送出對話失敗時，錯誤列沒有 `text` 欄位，優先使用 `sendErrors`。唯讀請求的 `text` 為模型回覆或空字串，沿用共用說明並保留代碼與 `detail`。已知操作結果不會套用「可能已經執行」的提示。
- 对话记录（提供 `request` 时用到）：`history`（入口与列表标题）、`back`、`loading`、`loadFailed`、`retry`、`empty`（列表或对话里什么都没有时的一句）、`readOnly`（详情底部的说明）、`all`（列表底部「全部」的名称与标题）、`earlier`（没有时间的旧消息上方的分隔）、`platforms: { [platform]: 名称 }`、`media: { image, video, play, download }`（`play` 是视频块的无障碍名称，`download` 是视频放不了时的下载链接文字）、`messageCount(count) => string`、`formatTime(isoString) => string`（列表里的更新时间）、`formatDate(isoString) => string`（消息之间的日期分隔）。

只要状态和收发逻辑、自己画界面时，用 `useAiAssistant({ transport, resume, active, lang, timeoutMs, maxLength, onReply })`，返回 `{ input, setInput, messages, pending, send, reset, maxLength }`。

## transport 契约

- `prepareUi(followUp, requestId, input)`（可選）在發問時回傳 `{ ui, apply, feedback?, isCurrent? }`。`feedback` 由宿主寫入實際導覽與操作結果，與本輪的提議一起承接。`isCurrent()` 核對帳號和外部導覽版本。本輪原句留給前端核對裝置，不加入 `ui` 重複傳送。`apply(uiAction, active)` 在等待裝置就緒後須再次檢查 `active()`，只在本輪有效、氣泡仍顯示且客服未接手時執行一次，可回傳 `undefined`、`{ followUp }`、`{ href }` 或 `{ outcome, followUp? }`，不回傳句子。沒有 `outcome` 時顯示模型本輪的回覆；有 `outcome` 時，畫面只回報核對過的事實，句子交給 `transport.outcome` 的模型撰寫。`followUp` 只在本機承接客人的下一句，切換對話、關閉面板或插入其他訊息即失效。
- `outcome({ sessionId, requestId, lang, outcome })`（可選）把畫面回報的結果交給模型寫成一句，回傳該句文字，失敗時拋出帶 `code`、`detail` 的錯誤。`outcome` 為 `{ code, target?, device?, value? }`：`code` 是 `confirm`、`saved`、`sent`、`cancelled`、`invalid`、`select`、`choose`、`unsupported`、`unavailable`、`changed`、`manual`、`loading`、`bluetooth`、`unconfirmed`、`expired` 之一，`target` 是功能代號，`device` 是核對過的裝置名稱，`value` 是畫面接受的值。`lang` 取本輪回覆的 `replyLanguage`，沒有時用介面語言。這個請求唯讀，不觸發工具或寫入。等待句子期間維持等待狀態，不能再發問。顯示規則：
  - 寫成句子：助理訊息 `{ role: 'assistant', text }`。
  - 寫成句子且畫面自己有錯誤碼（未執行 `UI_CANCELLED`、執行時拋錯 `UI_UNKNOWN`）：錯誤列 `{ role: 'error', text, code, detail }`，顯示為「句子 (代碼 原因)」。
  - 寫不出句子（未提供 `outcome`、逾時、拒絕或空白）：不代寫，錯誤列 `{ role: 'error', code, detail }` 使用該次請求自己的錯誤碼（`TIMEOUT`、`SEND_FAILED`、`INTERNAL_ERROR` 等），`detail` 依序列出畫面錯誤碼、結果代碼、功能代號、裝置、值與原始原因。這樣的結果不會成為可確認的提議。
- `conversation`（可选）：`load()` 读取之前的对话编号，`save(id)` 在挂载和新对话时保存编号。不提供时，每次挂载均开启新对话。
- `send({ requestId, sessionId, text }, startSupport)` 將請求送到伺服器，失敗時拋錯或回傳 rejected Promise，介面顯示 `SEND_FAILED` 與錯誤訊息。宿主可附加時區、語言等欄位。已能確認收件身分的宿主可在送出時呼叫 `startSupport()`，等候首輪回覆期間即可收件。面板會在首輪未獲受理或未啟用客服時停止收件。
- `subscribe(cb, sync)`：服务端的回复交给 `cb`，返回取消订阅的函数。登录变更或当前画面已过时时，宿主调用 `sync()` 清除消息和草稿，重新读取当前对话编号。回复可在 `data` 中附加 `reset: true`，先清除旧消息和草稿再显示本次回复。成功时保留对话编号，失败时更换编号。
  - `{ sessionId, requestId, op: 'reply', data: { text, support?: { cursor, paused }, uiAction?, notices?, replyLanguage?, reset? } }`。排程通知已併入 `text`，導覽失敗或由操作結果替換原句時則單獨顯示 `notices`，結果說明和連結均沿用 `replyLanguage`。客服接手時 `text` 可為空字串，只結束等待，不顯示空白訊息。
  - `{ sessionId, requestId, op: 'error', data: { code, detail?, uncertain?, support?, reset? } }`。當送達結果不明時，`uncertain: true` 保留原收件地址與已讀位置。模型失敗時只要回包仍有 `support`，就照常接收真人訊息。
- `support({ sessionId, requestId, cursor }, signal)`（可選）唯讀查詢真人回覆，傳回 `{ messages: [{ id, text }], cursor, paused, hasMore?, closed? }`。對話可見且有收件游標時才查詢。空字串從頭補讀。有下一頁且游標已前進時連續讀取。活躍時每 3 秒一次，閒置或出錯降至 15 秒。`closed`、換人或新對話時停止。收起聊天、進入背景或收到新一輪回覆時，透過 AbortSignal 取消上一筆查詢，保留同一對話的已讀位置。查詢不會重送聊天指令。輪詢失敗時在訊息底部顯示單一錯誤狀態，成功後移除。
- `request({ op, ...params })`（可选）：一次性的读请求，返回 Promise，由宿主按 `requestId` 配对回复并负责超时；失败时 reject（带 `code`、`detail` 的会附在「加载失败」后面的括号里）。组件用到两种：
  - `request({ op: 'channels' })` → `{ channels: [{ key, platform, updatedAt, count }] }`（服务端已按最近更新排好）
  - `request({ op: 'history', key, cursor? })` → `{ key, platform, updatedAt, messages: [{ role: 'user' | 'assistant', text?, media?: 'image' | 'video', mediaUrl?, ts? }], nextCursor }`
  - `request({ op: 'history', all: true, cursor? })` → `{ all: true, messages: [{ key, role, text?, media?, mediaUrl?, ts? }], nextCursor }`（所有渠道按时间交错，`key` 是消息所属渠道）。`mediaUrl` 是图片 / 视频原件的短时链接：图片在气泡上方按比例显示（固定高度、懒加载、点开看大图），视频显示为可点的块、点了才加载；加载出错时按这条消息所在页的 `cursor` 重新请求一次、换上新链接，仍出错就显示 `media` 标记（视频另给下载链接）。没有 `mediaUrl` 时只显示标记
  - `history` 每次返回一页，页内按时间正序（旧的在前）；`nextCursor` 原样带回去取更早的一页，为 `null` 表示到头了。`ts` 是 ISO 时间，没有 `ts` 的是旧消息，总在最前，同一渠道的连在一起。

## 行为

- 回车发送，Shift+Enter 换行；输入法组字中按回车是确认候选，不发送。
- 一次只有一条请求在途，等待中不能再发。
- 逾時會釋放輸入，不撤銷或重送已交出的操作。聊天回覆遲到時只在該次逾時訊息旁補上文字。過期的操作不執行，只保留排程通知。等待裝置或模型說明逾時時顯示已知結果，之後的回執不能更新新一輪。
- 「新对话」换一个 `sessionId`，服务端据此从空历史开始；旧会话迟到的回复直接丢弃。
- 回复里的 http(s) 网址可以点（新标签页打开），不解析 Markdown。
- 对话记录只读；每次进入都重新取，加载中、空、出错各有提示，出错可重试。
- 渠道列表下面另起一组「全部」（列表非空时显示）：所有渠道的消息按时间排在一起，每段气泡上方小字标出渠道（同一渠道连续多条只标第一条，同平台多个账号带序号）；单个渠道里不标。
- 消息视图进入时滚到最新一条；往上滚到顶自动取更早一页，取到后位置不跳，内容不满一屏时接着取。跨天插日期分隔；没有时间的旧消息上方是「更早的消息」，不写时间。
- 关闭抽屉、`hidden` 都不清空对话；组件卸载后对话消失。

## 在 Biz3 中

Biz3 和兩個商店共用 webhook 的 `open_page`。每次發問只提供目前能用的功能代號，模型不能指定網址。Biz3 在 `routes/assistant.js` 依空間、權限與裝置解析目的頁，導覽時保持氣泡展開。收到新的外部導覽（含門鈴通知）後，待登入的舊連結及先前回覆都不能再切換頁面。需要選擇對象、掃碼或現場操作的流程會停在對應入口。

設定名稱、值與結果的說法都由模型撰寫。`useAssistantActions` 只回報結果代碼、功能代號、核對過的裝置名稱與畫面接受的值，i18n 不再保存這些句子。

`useAssistantActions` 依平台、型號和權限提供外觀、語言、個人與公司名稱、裝置名稱、通知、自動上鎖、關門上鎖、感應間隔、藍牙功率、雷達距離、觸發延遲、Hub LED 與 Android 小工具。Biz3 與官網共用 `assistantSettings` 的設定清單，只有 Biz3 提供當前可用選項 `choices`。提議只帶 `{ target, hasValue }`，具體內容留在本機。

Biz3 以本輪原句和裝置清單核對寫入對象。裝置不明確時不直接寫入。完整原名優先。只有客人親自選取的裝置可消除站內同名歧義，首頁預選和跨站交接都不能代選。確認只使用上一輪在畫面上核對過的提議，不從確認句重新選裝置。若韌體刻度會讓雷達顯示的距離不同，先詢問客人是否接受裝置可顯示的值。

改名時須明確指明對象和完整的新名稱。只回答名稱或未指明原裝置時，先提出含欄位名稱和新值的提議，確認後才儲存。同欄位改口時，Biz3 依實際的裝置 ID 判斷是否替換同一筆提議。替換的值須重新確認，明確指定另一台則使用新裝置的控制項。

客人明確要求套用特定值時，`{ target, value, apply: true }` 會導覽到設定頁並使用該欄位的儲存操作。只問位置時會同時詢問是否代設。尚未指定值會繼續詢問，`value: null` 則只導覽。回覆「好」時，`{ target, confirmed: true }` 只接受上一輪在本機展示的提議。兩種寫入都要核對帳號、頁面、裝置、權限和畫面值。手動編輯或裝置回報值改變會使原提議失效。有值的提議與直接指令等待控制項就緒最多五秒，逾時不補寫。跨站交接最多只會提議，歷史紀錄、重複回覆和客服訊息不會觸發操作。

Biz3 的适配层是 `src/hooks/useBizAiAssistant.js`：经 WebSocket 路由 `biz3AiChat` 收发（对话记录按 `op` 区分），附带浏览器时区与界面语言，文案取自 i18n 命名空间 `aiAssistant`。挂载在 `src/components/BizAiAssistant.js`（由 `App.js` 挂在路由之外，切换页面和空间都不卸载），只对已登录、非访客的会话显示；登录页、切换空间的加载过程只隐藏不卸载；悬浮按钮挡到页面上的东西时由用户拖开，不按页面隐藏。服务端实现与消息契约见 candyhouse-aws `lambda/ai_webhook-stack/docs/architecture/webhook.md`「Biz3 网页对话」。

面板和对话记录按登录账号 `subUUID` 区分。页面资料与连接账号不一致、访客、网页其他分页登出清空存储时，卸下整个面板。切换空间、同账号重连保留草稿和对话。收发前的账号核对只保护页面显示，后端始终以连接身份授权。

聊天、收件與操作結果分別保留原始錯誤碼及原因。唯讀查詢和交接失敗不套用聊天請求的提示。

## 在日本站和 Global 中

主題透過 Liquid 宣告可用的站內目的地。指定商品時，嵌入頁以 `shopProduct` 轉送本店的商品代號（`handle`）和可選的規格編號（`variantId`）。要求搜尋時才用 `shopSearch` 傳關鍵字。父頁核對來源、視窗與目的地後自行組合站內網址。客人手動換頁或由助理導覽時，下一頁都會核對店別、登入標記和對話位置，再向後端讀回對話。客人已收起氣泡時，等到重新展開才讀取。唯讀恢復途中若斷線或伺服器暫時無法回應，下次載入保留原位置補讀，不重送提問。官網沒有裝置代設能力。發布時依序更新 webhook、Biz3 和兩店主題。

跨站連結只攜帶五分鐘內有效的單次代碼。兩端的氣泡已驗證為同一個帳號時，才接續近期文字與已讀的客服回覆。訪客只導覽，不傳遞私人對話或授權。Biz3 沒有收到可見的提問時不建立待確認提議。主題不傳 Shopify 顧客編號或登入狀態。氣泡未登入時，每次送出訊息前先向登入服務查詢這個瀏覽器的登入（`POST /link`，`{ storefront: true }`），查到就沿用，查不到或逾時照常以訪客身分對話。氣泡已登入其他帳號時不替換。Biz3 收到失效連結時保留正在進行的對話和草稿，並回報 `expired` 讓模型說明。商店兌換失敗時顯示原始錯誤（連結失效且已有訪客身分時，前面加上模型寫的一句），保留原頁對話位置與客服游標，失敗頁不讀原對話，客人再次發問時才另開對話。

日本站與 Global 共用 `?embed=assistant&lang=…` 和 `src/StorefrontAssistant.js`。依父視窗的實際來源決定店別，語言僅影響顯示。兩站共用氣泡登入，各自保存對話編號。查單依已驗證的信箱查詢所在商店，日本店使用 JP#，Global 使用 US#。父页和 iframe 通过 `postMessage` 相互校验来源和窗口。停靠或窗口尺寸改变时，助手通过 `biz-chat:layout` 报告按钮中心，父页只在该处显示 iframe。拖动和展开时中心为 `null`，父页解除裁切。开发环境可用 `REACT_APP_STOREFRONT_ORIGIN` 指定本地店铺来源。

在同一分頁內切換商品時，`sessionStorage` 保存對話編號與最後一次成功回覆的請求編號。已有登入標記時，送出首輪就記下尚未讀取，讓客人在收到回覆前切換商品也能補讀。`conversation.saveSupport` 另存已讀游標，`loadSupport` 僅在店別、對話編號、請求編號和登入標記一致時沿用，不存正文。新對話更換編號。從快取恢復舊頁時，若登入或任一編號已變更，清空過時的訊息和草稿，沿用分頁目前的對話編號。這樣在另一頁查看更早的訂單後，舊頁不會再顯示上一批選項，服務端仍能理解「第二筆」等追問。瀏覽器禁止儲存時，對話只在當前頁面延續。

两个入口共用 `src/hooks/useAiAssistantContent.js` 提供的文案和 LINE、X 链接。官網向同源的 `/storefront-chat` 送出訊息。沒有訪客標記時，在同一把鎖內先送 `{ op: 'open', sessionId, requestId, store }`，取得 `{ contextTag, expiresAt, signedIn? }` 和訪客 Cookie 後才啟動收件。沿用網站登入時，這一步另帶一次性票據 `login`。之後以獨立的請求編號送出 `{ text, sessionId, requestId, store, timezone?, lang?, contextTag }`。回覆為 `{ text, contextTag, expiresAt, signedIn?, reset?, support?, uiAction?, replyLanguage?, notices? }`。錯誤包含 `code` 和可選的 `detail`。模型失敗時如仍有客服收件位置，HTTP 200 也可能包含 `code` 和 `uncertain: true`。`storefrontTransport.js` 原样透传 candyhouse-aws `storefrontHttp.mjs` 的 `code`，`detail` 附 HTTP 状态或网络错误原因。登录由服务端的私信流程处理，网页不加载 Biz3 的登录页或历史记录。

同源标签页通过 `localStorage` 同步服务端签发的登录标记和过期时间（Unix 秒）。标记只用于检查登录状态是否改变，不能用于登录。登录和登出后只保留本轮确认，其他标签页清空旧画面。恢复页面、收发消息和到期时也会核对标记。伺服器拒絕舊標記（`CHAT_SESSION_CHANGED`）時清除舊畫面與草稿，丟棄遲到的回覆。斷網、伺服器異常或無法解析聊天回覆時，只繼續以原身分收件，不重送訊息。

存储不可用时，同源标签页通过 `BroadcastChannel` 通知彼此清理旧对话，广播不包含对话正文。写入超限时会尝试移除旧标记，方便从浏览器缓存恢复的页面发现变化。两种机制都不可用时，切回页面会清空原对话和草稿。

`src/services/storefrontTransport.js` 在本页有请求在途时直接返回 `CHAT_BUSY`，包括等待超时或已经切到新对话的情况。支持 Web Locks 时，多个标签页也共用一把锁。消息不会排队或自动重发。

服务端按 cookie 检查重复请求和并发。没有 Web Locks 且尚未领取 cookie 时，两个标签页同时首次发送可能分别创建会话，使其中一条回复失效。后续请求携带的标记与 cookie 不符时，服务端在调用模型前返回 HTTP 409，界面显示 `CHAT_SESSION_CHANGED`。
