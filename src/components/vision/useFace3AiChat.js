import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** 打字代说每句最多 100 字（按字符计，与 Worker 的 parseSayRequest 一致） */
export const AI_SAY_MAX_CHARS = 100;
/* 本次观看期间房间里收到的（之前的从云端历史读）；太长的对话只留最近这些条 */
const MAX_MESSAGES = 200;
const NO_FEATURES = Object.freeze({ say: false, transcript: false, takeover: false });
const NO_HISTORY = Object.freeze([]);

export const countChars = (text) => [...text].length;

const keepRecent = (list) => (list.length > MAX_MESSAGES ? list.slice(list.length - MAX_MESSAGES) : list);

/**
 * 文字代聊的会话内状态（AI 会话期间，经 LiveKit 观看端）：主人、访客、AI 三方按到达顺序排成一条对话，
 * 排在云端历史（history，useFace3AiChatHistory 读到的）后面；两边编号相同的以历史为准，不重复显示。
 *
 * 消息（at 为时刻，毫秒）：
 *   主人  { id: 'owner:<编号>', role: 'owner', text, status: 'sending' | 'sent' | 'failed', reason, clientId, at }
 *         clientId 随代说发给 Worker，落库时沿用，历史里的这句编号相同
 *   访客  { id: 'visitor:<segment>', role: 'visitor', text, final, at }   同一句按 segment 合并，未定稿时 final=false
 *   AI    { id: 'ai:<reply>', role: 'ai', text, interrupted, at } AI 自己说的一句话，说完（或被打断）才到，每句一条
 *
 * features 每轮连接由观看端的 onAiChat 回报，连接重来时先清空（setFeatures(null)）；其中 takeover 为当前由谁应答访客：
 *   true 为 AI 接管，false 为主人打字、AI 只负责念；
 * 消息在同一次观看（自动重连 / 手动重试）里保留。
 *
 * @param {{ current: { aiSay?: (text: string, id?: string) => Promise<object> } | null }} viewerRef 当前观看端句柄（另有 aiTakeover(on)）
 * @param {(available: boolean) => void} [onAvailableChange] 能不能用变化时通知（Face3Provider 据此算文字代聊的状态）
 * @param {Array<object>} [history] 这台的云端历史（按时间正序）
 * @param {{ started?: boolean, onTakeoverError?: (error: Error) => void }} [options]
 *   started：已经点过输入框、开始打字；onTakeoverError：切换由谁应答没成功
 */
export function useFace3AiChat(
  viewerRef,
  onAvailableChange,
  history = NO_HISTORY,
  { started = false, onTakeoverError } = {}
) {
  const [features, setFeaturesState] = useState(NO_FEATURES);
  const [takeoverPending, setTakeoverPending] = useState(false);
  const [messages, setMessages] = useState([]);
  const seq = useRef(0);
  /* 主人每句的编号前缀：每次观看不同，同一账号多个页面同时发也不会撞 */
  const clientPrefix = useRef(`b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);

  const setFeatures = useCallback((next) => {
    const say = Boolean(next?.say);
    const transcript = Boolean(next?.transcript);
    const takeover = Boolean(next?.takeover);
    setFeaturesState((prev) =>
      prev.say === say && prev.transcript === transcript && prev.takeover === takeover
        ? prev
        : { say, transcript, takeover }
    );
  }, []);

  /** 切换由谁应答访客：true 交给 AI，false 换回打字。没成功时保持原状并回报 */
  const setTakeover = useCallback(
    async (on) => {
      setTakeoverPending(true);
      try {
        const takeover = await viewerRef.current.aiTakeover(on);
        setFeaturesState((prev) => (prev.say ? { ...prev, takeover } : prev));
      } catch (err) {
        onTakeoverError?.(err);
      } finally {
        setTakeoverPending(false);
      }
    },
    [onTakeoverError, viewerRef]
  );

  /* 开始打字时 AI 可能正在接待（召唤来的、自动接待的）：换成打字。每次开始只换一次，之后由「AI 接管」按钮决定 */
  const typingSet = useRef(false);
  useEffect(() => {
    if (!started) typingSet.current = false;
    else if (!typingSet.current && features.say) {
      typingSet.current = true;
      if (features.takeover) setTakeover(false);
    }
  }, [features.say, features.takeover, setTakeover, started]);

  const onTranscript = useCallback(({ segment, text, final }) => {
    if (!text) return;
    const id = `visitor:${segment}`;
    setMessages((list) => {
      const index = list.findIndex((message) => message.id === id);
      if (index < 0) return keepRecent([...list, { id, role: 'visitor', text, final, at: Date.now() }]);
      /* 已定稿的不让晚到的未定稿覆盖 */
      if (list[index].final && !final) return list;
      const next = list.slice();
      next[index] = { ...list[index], text, final };
      return next;
    });
  }, []);

  /* AI 发言每句只推送一次；同一编号重复到达（重连后重发）不重复显示 */
  const onReply = useCallback(({ id: replyId, text, interrupted }) => {
    if (!text) return;
    const id = `ai:${replyId}`;
    setMessages((list) =>
      list.some((message) => message.id === id)
        ? list
        : keepRecent([...list, { id, role: 'ai', text, interrupted: Boolean(interrupted), at: Date.now() }])
    );
  }, []);

  const update = useCallback((id, changes) => {
    setMessages((list) => list.map((message) => (message.id === id ? { ...message, ...changes } : message)));
  }, []);

  /* 重发用同一个 clientId：上一次其实已受理（只是回包丢了）时，Worker 落库写到同一条，不会多出一句 */
  const deliver = useCallback(
    async (id, text, clientId) => {
      update(id, { status: 'sending', reason: null, detail: null });
      const viewer = viewerRef.current;
      if (!viewer?.aiSay) {
        update(id, { status: 'failed', reason: 'NOT_READY' });
        return;
      }
      try {
        await viewer.aiSay(text, clientId);
        update(id, { status: 'sent' });
      } catch (err) {
        update(id, { status: 'failed', reason: err?.reason || 'failed', detail: err?.detail });
      }
    },
    [update, viewerRef]
  );

  /** 发一句。内容为空或超长时不发，返回 false（输入框据此决定是否清空）。 */
  const send = useCallback(
    (raw) => {
      const text = String(raw || '').trim();
      if (!text || countChars(text) > AI_SAY_MAX_CHARS) return false;
      seq.current += 1;
      const clientId = `${clientPrefix.current}-${seq.current}`;
      const id = `owner:${clientId}`;
      setMessages((list) =>
        keepRecent([...list, { id, role: 'owner', text, status: 'sending', reason: null, clientId, at: Date.now() }])
      );
      deliver(id, text, clientId);
      return true;
    },
    [deliver]
  );

  const resend = useCallback(
    (message) => {
      if (message?.role === 'owner' && message.status === 'failed') deliver(message.id, message.text, message.clientId);
    },
    [deliver]
  );

  /** 交给观看端的回调（onAiChat / onTranscript）；isCancelled() 为真时（这轮连接已作废）忽略 */
  const handlersFor = useCallback(
    (isCancelled) => ({
      onAiChat: (next) => {
        if (!isCancelled()) setFeatures(next);
      },
      onTranscript: (transcript) => {
        if (!isCancelled()) onTranscript(transcript);
      },
      onReply: (reply) => {
        if (!isCancelled()) onReply(reply);
      },
    }),
    [onReply, onTranscript, setFeatures]
  );

  const available = features.say || features.transcript;
  useEffect(() => {
    onAvailableChange?.(available);
  }, [available, onAvailableChange]);

  /* 历史在前、本次收到的在后；历史里已有的（重读后补进来的）不再重复。发送中、发送失败的主人消息只在本地 */
  const shown = useMemo(() => {
    if (!history.length) return messages;
    const ids = new Set(history.map((message) => message.id));
    return [...history, ...messages.filter((message) => !ids.has(message.id))];
  }, [history, messages]);

  return useMemo(
    () => ({
      features,
      available,
      messages: shown,
      takeoverPending,
      setTakeover,
      setFeatures,
      handlersFor,
      send,
      resend,
    }),
    [features, available, shown, takeoverPending, setTakeover, setFeatures, handlersFor, send, resend]
  );
}
