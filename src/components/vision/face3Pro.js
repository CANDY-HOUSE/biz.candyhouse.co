import { useSyncExternalStore } from 'react';

/**
 * 高级功能（付费）的设置，一台设备一份，存在云端（Face3_qr op:settingsGet 读、premiumSet 写，表 face3_status），
 * 绑过这台设备的人看到的都一样；改要拥有者 / 管理员（canEdit）。还没有付费流程，「点亮」先只是其中一个开关。
 *   pro          高级功能总开关
 *   aiReception  自动接待（有人来访时 AI 代主人接待）。云端还没有按来访自动派 AI 的调度，先只存这个开关，不影响现在的行为；
 *                要让数字人现在就出现在门铃上，用列表里的「召唤 AI」
 *   textChat     访客对话：画面上显示对话和输入框，打的字由 AI 念给访客，也可以让 AI 接管（开关在 Face3Services 的那一行，对话本身在 Face3AiChat）。
 *                没存过时云端按开给：点亮高级功能后默认就有
 *   canEdit      这个账号能不能改；loaded：这次打开后是否已从云端读到
 *
 * 这里只是这次打开期间各台设置在内存里的一份，不存本机：读、写云端在 Face3Provider（loadSettings / saveSettings），
 * 读到或改了就放进来，用到的组件按设备订阅。还没读到时按没点亮（总开关关着，其余的都不生效）。
 */
const EMPTY = Object.freeze({ loaded: false, canEdit: false, pro: false, aiReception: false, textChat: true });
const idOf = (deviceUUID) => String(deviceUUID || '').toUpperCase();
const settings = new Map(); // 大写 UUID → { loaded, canEdit, pro, aiReception, textChat }
const listeners = new Set();
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** 这台此刻的设置（不订阅变化：在点击等事件里现读现用） */
export const getFace3Settings = (deviceUUID) => settings.get(idOf(deviceUUID)) || EMPTY;
export const isFace3ProOn = (deviceUUID) => getFace3Settings(deviceUUID).pro;

/** 放进读到 / 改了的那几项（其余不动），通知订阅的组件 */
export const putFace3Settings = (deviceUUID, patch) => {
  const id = idOf(deviceUUID);
  if (!id) return;
  settings.set(id, { ...getFace3Settings(id), ...patch });
  listeners.forEach((listener) => listener());
};

export const useFace3Settings = (deviceUUID) => {
  const id = idOf(deviceUUID);
  return useSyncExternalStore(subscribe, () => getFace3Settings(id));
};

/* 画面底边那一行：高级功能入口在最左（left 8，宽 32）；通话那组在画面正中，画面框窄到正中放不下时就接在入口的后面
   （call 是它最靠左能到的位置）。分在两个组件里（Face3Services、Face3LiveView），改一个要看另一个 */
export const FRAME_ROW = { call: 46 };
