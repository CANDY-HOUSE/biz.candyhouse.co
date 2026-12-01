# ai-assistant

右下角悬浮按钮 + 多轮对话面板：用户输入一句话，交给服务端的 AI 按语义调用工具，再显示回复。宽屏是浮在右侧的圆角面板，窄屏是底部面板。

颜色只用 MUI 主题的标准色（`background.paper`、`text.*`、`divider`、`action.*`、`primary`），深浅色跟着宿主主题走。

本目录只依赖 React 与 MUI（`@mui/material`、`@mui/icons-material`），**不 import 宿主项目的任何模块**。传输层、文案、能力范围（scope）都由调用方传入，所以整个目录可以原样搬到别的页面或项目。提交前可以这样检查边界：

```bash
grep -nE "from '(\.\./|@/|@[a-z]+/)" src/components/ai-assistant/*.js | grep -v "@mui/"
```

没有输出才算通过。

## 用法

```jsx
import AiAssistant from '@/components/ai-assistant';

<AiAssistant transport={transport} scope="schedule" labels={labels} onReply={() => refreshList()} />;
```

| prop        | 说明                                                                                                                                                                                                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `transport` | `{ send(req), subscribe(cb) }`，见下文。对象引用要保持稳定（`useMemo`）                                                                                                                                                                                                                              |
| `scope`     | 服务端定义的能力范围，决定 AI 能用哪些工具。目前只有 `schedule`（定时任务）                                                                                                                                                                                                                          |
| `labels`    | `{ open, title, newChat, close, placeholder, send, thinking, intro, examples: string[], errors: { TIMEOUT, SEND_FAILED, TEXT_TOO_LONG, UNAUTHORIZED, INVALID_REQUEST, INTERNAL_ERROR } }`；`examples` 是还没有对话时列出的示例句，点一句填进输入框（不自动发送）；未知错误码按 `INTERNAL_ERROR` 显示 |
| `onReply`   | 收到回复后调用，参数是回复的 `data`。用来刷新页面数据                                                                                                                                                                                                                                                |
| `maxLength` | 单条输入上限，缺省 500，与服务端一致                                                                                                                                                                                                                                                                 |
| `timeoutMs` | 等待回复的超时，缺省 60000                                                                                                                                                                                                                                                                           |
| `fabSx`     | 调整悬浮按钮位置，避开页面上已有的浮动元素                                                                                                                                                                                                                                                           |

只要状态和收发逻辑、自己画界面时，用 `useAiAssistant({ transport, scope, timeoutMs, maxLength, onReply })`，返回 `{ messages, pending, send, reset, maxLength }`。

## transport 契约

- `send({ requestId, sessionId, text, scope })`：把请求发给服务端，失败时抛错或返回 rejected Promise（界面提示 `SEND_FAILED`）。宿主可以附加自己的字段（如时区、界面语言）。
- `subscribe(cb)`：服务端的回复交给 `cb`，返回取消订阅的函数。回复形如：
  - `{ sessionId, requestId, op: 'reply', data: { text } }`
  - `{ sessionId, requestId, op: 'error', data: { code } }`

## 行为

- 回车发送，Shift+Enter 换行；输入法组字中按回车是确认候选，不发送。
- 一次只有一条请求在途，等待中不能再发。
- 超时只结束等待并提示，不撤销请求：服务端可能已经执行了操作，同一会话里迟到的回复仍会显示出来。
- 「新对话」换一个 `sessionId`，服务端据此从空历史开始；旧会话迟到的回复直接丢弃。
- 关闭抽屉不清空对话；离开页面（组件卸载）后对话消失。

## 在 Biz3 中

Biz3 的适配层是 `src/hooks/useBizAiAssistant.js`：经 WebSocket 路由 `biz3AiChat` 收发，附带浏览器时区与界面语言，文案取自 i18n 命名空间 `aiAssistant`。服务端实现与消息契约见 candyhouse-aws `lambda/ai_webhook-stack/docs/architecture/webhook.md`「Biz3 网页对话」。
