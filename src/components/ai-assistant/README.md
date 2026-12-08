# ai-assistant

右下角悬浮按钮 + 多轮对话面板：用户输入一句话，交给服务端的 AI 按语义调用工具，再显示回复。宽屏是浮在右侧的圆角面板，窄屏是底部面板。面板里还有一层只读的「对话记录」（渠道列表 → 单个渠道或「全部」的消息），宿主提供 `transport.request` 时才显示入口。

颜色只用 MUI 主题的标准色（`background.paper`、`text.*`、`divider`、`action.*`、`primary`），深浅色跟着宿主主题走。

本目录只依赖 React 与 MUI（`@mui/material`、`@mui/icons-material`），**不 import 宿主项目的任何模块**。传输层、文案都由调用方传入，所以整个目录可以原样搬到别的页面或项目。提交前可以这样检查边界：

```bash
grep -nE "from '(\.\./|@/|@[a-z]+/)" src/components/ai-assistant/*.js | grep -v "@mui/"
```

没有输出才算通过。

## 用法

```jsx
import AiAssistant from '@/components/ai-assistant';

<AiAssistant transport={transport} labels={labels} onReply={() => refreshList()} />;
```

| prop        | 说明                                                                                                                                |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `transport` | `{ send(req), subscribe(cb), request?(req) }`，见下文。对象引用要保持稳定（`useMemo`）                                              |
| `labels`    | 界面文案，见下文「labels」                                                                                                          |
| `links`     | 同一个助手在别处的入口 `[{ platform, href }]`（如 LINE、X 的官方账号），写进欢迎页的说明里，点了在新页面打开；标志见 `platforms.js` |
| `onReply`   | 收到回复后调用，参数是回复的 `data`。用来刷新页面数据                                                                               |
| `maxLength` | 单条输入上限，缺省 500，与服务端一致                                                                                                |
| `timeoutMs` | 等待回复的超时，缺省 60000                                                                                                          |
| `fabInset`  | 悬浮按钮离底部、离顶部至少多远；初始停在离底部这么远处，可拖动，松手后贴边并记住位置                                                |
| `hidden`    | 暂时不显示（按钮与面板都收起），对话保留；要清空对话就卸载组件                                                                      |

### labels

- 对话：`open`、`title`、`newChat`、`close`、`placeholder`、`send`、`thinking`、`intro`、`examples: string[]`（还没有对话时列出的示例句，点一句填进输入框，不自动发送）、`alsoOn`（接在 `intro` 后面的半句，如「{LINE}・{X} の DM でも…」：花括号里的渠道换成 `links` 里对应的带标志链接，名称取自 `platforms`）。
- 错误：`errors: { TIMEOUT, SEND_FAILED, TEXT_TOO_LONG, UNAUTHORIZED, INVALID_REQUEST, INTERNAL_ERROR }`，未知错误码按 `INTERNAL_ERROR` 显示；句子后面用括号附上错误码和底层给的原因。
- 对话记录（提供 `request` 时用到）：`history`（入口与列表标题）、`back`、`loading`、`loadFailed`、`retry`、`empty`（列表或对话里什么都没有时的一句）、`readOnly`（详情底部的说明）、`all`（列表底部「全部」的名称与标题）、`earlier`（没有时间的旧消息上方的分隔）、`platforms: { [platform]: 名称 }`、`media: { image, video, play, download }`（`play` 是视频块的无障碍名称，`download` 是视频放不了时的下载链接文字）、`messageCount(count) => string`、`formatTime(isoString) => string`（列表里的更新时间）、`formatDate(isoString) => string`（消息之间的日期分隔）。

只要状态和收发逻辑、自己画界面时，用 `useAiAssistant({ transport, timeoutMs, maxLength, onReply })`，返回 `{ messages, pending, send, reset, maxLength }`。

## transport 契约

- `send({ requestId, sessionId, text })`：把请求发给服务端，失败时抛错或返回 rejected Promise（界面提示 `SEND_FAILED`，括号里附上抛出的 `message`）。宿主可以附加自己的字段（如时区、界面语言）。
- `subscribe(cb)`：服务端的回复交给 `cb`，返回取消订阅的函数。回复形如：
  - `{ sessionId, requestId, op: 'reply', data: { text } }`
  - `{ sessionId, requestId, op: 'error', data: { code } }`
- `request({ op, ...params })`（可选）：一次性的读请求，返回 Promise，由宿主按 `requestId` 配对回复并负责超时；失败时 reject（带 `code`、`detail` 的会附在「加载失败」后面的括号里）。组件用到两种：
  - `request({ op: 'channels' })` → `{ channels: [{ key, platform, updatedAt, count }] }`（服务端已按最近更新排好）
  - `request({ op: 'history', key, cursor? })` → `{ key, platform, updatedAt, messages: [{ role: 'user' | 'assistant', text?, media?: 'image' | 'video', mediaUrl?, ts? }], nextCursor }`
  - `request({ op: 'history', all: true, cursor? })` → `{ all: true, messages: [{ key, role, text?, media?, mediaUrl?, ts? }], nextCursor }`（所有渠道按时间交错，`key` 是消息所属渠道）。`mediaUrl` 是图片 / 视频原件的短时链接：图片在气泡上方按比例显示（固定高度、懒加载、点开看大图），视频显示为可点的块、点了才加载；加载出错时按这条消息所在页的 `cursor` 重新请求一次、换上新链接，仍出错就显示 `media` 标记（视频另给下载链接）。没有 `mediaUrl` 时只显示标记
  - `history` 每次返回一页，页内按时间正序（旧的在前）；`nextCursor` 原样带回去取更早的一页，为 `null` 表示到头了。`ts` 是 ISO 时间，没有 `ts` 的是旧消息，总在最前，同一渠道的连在一起。

## 行为

- 回车发送，Shift+Enter 换行；输入法组字中按回车是确认候选，不发送。
- 一次只有一条请求在途，等待中不能再发。
- 超时只结束等待并提示，不撤销请求：服务端可能已经执行了操作，同一会话里迟到的回复仍会显示出来。
- 「新对话」换一个 `sessionId`，服务端据此从空历史开始；旧会话迟到的回复直接丢弃。
- 回复里的 http(s) 网址可以点（新标签页打开），不解析 Markdown。
- 对话记录只读；每次进入都重新取，加载中、空、出错各有提示，出错可重试。
- 渠道列表下面另起一组「全部」（列表非空时显示）：所有渠道的消息按时间排在一起，每段气泡上方小字标出渠道（同一渠道连续多条只标第一条，同平台多个账号带序号）；单个渠道里不标。
- 消息视图进入时滚到最新一条；往上滚到顶自动取更早一页，取到后位置不跳，内容不满一屏时接着取。跨天插日期分隔；没有时间的旧消息上方是「更早的消息」，不写时间。
- 关闭抽屉、`hidden` 都不清空对话；组件卸载后对话消失。

## 在 Biz3 中

Biz3 的适配层是 `src/hooks/useBizAiAssistant.js`：经 WebSocket 路由 `biz3AiChat` 收发（对话记录按 `op` 区分），附带浏览器时区与界面语言，文案取自 i18n 命名空间 `aiAssistant`。挂载在 `src/components/BizAiAssistant.js`（由 `App.js` 挂在路由之外，切换页面和空间都不卸载），只对已登录、非访客的会话显示；登录页、切换空间的加载过程只隐藏不卸载；悬浮按钮挡到页面上的东西时由用户拖开，不按页面隐藏。服务端实现与消息契约见 candyhouse-aws `lambda/ai_webhook-stack/docs/architecture/webhook.md`「Biz3 网页对话」。
