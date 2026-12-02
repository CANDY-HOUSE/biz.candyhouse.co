import { useSyncExternalStore } from 'react';

/**
 * Pro（付费的高级功能）是否已开通。还没有付费流程和服务端的资源，先在本机记一个标记：整个账号一份，
 * 所有画面框共用（列表上每张卡片各有一个 Pro 开关，一处改了都跟着变）。
 * localStorage 在无痕 / 禁用存储时会抛：读不到当作没开通，存不了就只在这次打开期间有效
 */
const PRO_KEY = 'face3.pro';
let proOn = null;
const listeners = new Set();
const getPro = () => {
  if (proOn === null) {
    try {
      proOn = localStorage.getItem(PRO_KEY) === '1';
    } catch (e) {
      proOn = false;
    }
  }
  return proOn;
};
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const setFace3Pro = (on) => {
  proOn = on;
  try {
    if (on) localStorage.setItem(PRO_KEY, '1');
    else localStorage.removeItem(PRO_KEY);
  } catch (e) {
    /* 见上 */
  }
  listeners.forEach((listener) => listener());
};

export const useFace3Pro = () => useSyncExternalStore(subscribe, getPro);

/** 此刻是否已点亮（不订阅变化：在点击等事件里现读现用） */
export const isFace3ProOn = getPro;

/**
 * 「AI 接待」（有人来访时 AI 自动代主人接待）的设置。云端还没有按来访自动派 AI 的调度，先只在本机记这个开关：
 * 不发任何请求，也不影响现在的行为。要让数字人现在就出现在门铃上，用列表里的「召唤 AI」
 */
const RECEPTION_KEY = 'face3.aiReception';
let receptionOn = null;
const receptionListeners = new Set();
const getReception = () => {
  if (receptionOn === null) {
    try {
      receptionOn = localStorage.getItem(RECEPTION_KEY) === '1';
    } catch (e) {
      receptionOn = false;
    }
  }
  return receptionOn;
};
const subscribeReception = (listener) => {
  receptionListeners.add(listener);
  return () => receptionListeners.delete(listener);
};

export const setFace3AiReception = (on) => {
  receptionOn = on;
  try {
    if (on) localStorage.setItem(RECEPTION_KEY, '1');
    else localStorage.removeItem(RECEPTION_KEY);
  } catch (e) {
    /* 见上 */
  }
  receptionListeners.forEach((listener) => listener());
};

export const useFace3AiReception = () => useSyncExternalStore(subscribeReception, getReception);

/* 画面上的对话显示还是隐藏：记在这台设备的浏览器 / APP 里，下次打开、切到实时再切回来都照旧；所有画面框共用。
   开关在高级功能的列表里（Face3Services 的"文字对聊"那一行），对话本身在 Face3AiChat。读不了存储时只管当次 */
const CHAT_HIDDEN_KEY = 'bizFace3ChatHidden';
let chatHidden = null;
const chatListeners = new Set();
const getChatHidden = () => {
  if (chatHidden === null) {
    try {
      chatHidden = localStorage.getItem(CHAT_HIDDEN_KEY) === '1';
    } catch (e) {
      chatHidden = false;
    }
  }
  return chatHidden;
};
const subscribeChatHidden = (listener) => {
  chatListeners.add(listener);
  return () => chatListeners.delete(listener);
};

export const setFace3ChatHidden = (hidden) => {
  chatHidden = hidden;
  try {
    localStorage.setItem(CHAT_HIDDEN_KEY, hidden ? '1' : '0');
  } catch (e) {
    /* 存不了就只管当次 */
  }
  chatListeners.forEach((listener) => listener());
};

export const useFace3ChatHidden = () => useSyncExternalStore(subscribeChatHidden, getChatHidden);

/* 画面底边那一行：高级功能入口在最左（left 8，宽 32）；通话那组在画面正中，画面框窄到正中放不下时就接在入口的后面
   （call 是它最靠左能到的位置）。分在两个组件里（Face3Services、Face3LiveView），改一个要看另一个 */
export const FRAME_ROW = { call: 46 };
