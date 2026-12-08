// Hub3 Pro 的四路输出：继电器 1/2、JEM-A 门锁 1/2。
// 使能位与状态都存在后台 hub3_status.relay_info 里：
//   enable1/enable2、status1/status2          —— 继电器
//   jemaEnable1/jemaEnable2、jemaStatus1/jemaStatus2 —— JEM-A（状态 0=解锁 1=上锁 2=未知）
//   jemaMode1/jemaMode2 —— JEM-A 运行模式（设备上报，0=A 1=B 2=E，缺省 A）
// 未写过的使能位按默认值：继电器 1、门锁 1 开，继电器 2、门锁 2 关。

export const HUB3_OUTPUTS = [
  { kind: 'relay', index: 1, enableKey: 'enable1', defaultEnabled: true },
  { kind: 'relay', index: 2, enableKey: 'enable2', defaultEnabled: false },
  { kind: 'jema', index: 1, enableKey: 'jemaEnable1', defaultEnabled: true },
  { kind: 'jema', index: 2, enableKey: 'jemaEnable2', defaultEnabled: false },
];

export const isHub3OutputEnabled = (relayInfo, output) => {
  const value = (relayInfo || {})[output.enableKey];
  return value === undefined || value === null ? output.defaultEnabled : Number(value) === 1;
};

export const JEMA_MODES = ['A', 'B', 'E'];

// 该路 JEM-A 的运行模式（0=A 1=B 2=E），未上报过按 A
export const hub3JemaMode = (relayInfo, index) => {
  const mode = Number((relayInfo || {})[`jemaMode${index}`]);
  return mode >= 0 && mode < JEMA_MODES.length ? mode : 0;
};

// 每个 enableKey 是否使能，供设置页开关使用
export const hub3OutputEnableMap = (relayInfo) =>
  Object.fromEntries(HUB3_OUTPUTS.map((o) => [o.enableKey, isHub3OutputEnabled(relayInfo, o)]));

// 卡片上一行放的按钮越多越小：2 个及以下保持原尺寸，3 个缩到 80%，4 个缩到 66%
export const hub3OutputButtonSize = (baseSize, count) =>
  count >= 4 ? Math.round(baseSize * 0.66) : count === 3 ? Math.round(baseSize * 0.8) : baseSize;
