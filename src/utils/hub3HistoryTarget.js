import { Buffer } from 'buffer';
import i18n from '@/i18n';

// Hub3 Pro 开锁历史的 parameter（base64 的 7 字节 mech_status，固件 app_unlock_history.c）：
//   [0..1] 电量  [2] 目标  [3] 来源  [4] 延长  [5] 动作  [6] 0
// 目标：0=两路继电器 1/2=继电器 1/2 0x11/0x12=JEM-A 门锁 1/2；动作：0=开锁/解锁 1=上锁 2=翻转
// 只有 Hub3 Pro 的记录按此解析：锁类设备的 parameter 也是 7 字节，但含义不同。
const JEMA_TARGET_BASE = 0x10;

export const decodeHub3HistoryTarget = (parameter) => {
  if (!parameter) return null;
  let bytes;
  try {
    bytes = Buffer.from(parameter, 'base64');
  } catch {
    return null;
  }
  if (bytes.length < 6) return null;
  const target = bytes[2];
  const action = bytes[5];
  if (target === 0) return { kind: 'relay', index: 0, action };
  if (target === 1 || target === 2) return { kind: 'relay', index: target, action };
  if (target === JEMA_TARGET_BASE + 1 || target === JEMA_TARGET_BASE + 2) {
    return { kind: 'jema', index: target - JEMA_TARGET_BASE, action };
  }
  return null;
};

// 例：「继电器 1」「继电器 1+2」「JEM-A 门锁 2」「JEM-A 门锁 1 · 上锁」；解不出时返回空串
export const hub3HistoryTargetLabel = (parameter) => {
  const t = decodeHub3HistoryTarget(parameter);
  if (!t) return '';
  const name =
    t.kind === 'jema'
      ? i18n.t('pages.sesameAccessControlDevice.event.hub3Jema', { index: t.index })
      : t.index === 0
        ? i18n.t('pages.sesameAccessControlDevice.event.hub3RelayBoth')
        : i18n.t('pages.sesameAccessControlDevice.event.hub3Relay', { index: t.index });
  const actionName =
    t.kind === 'jema' && t.action === 1
      ? i18n.t('pages.sesameAccessControlDevice.event.hub3ActionLock')
      : t.kind === 'jema' && t.action === 2
        ? i18n.t('pages.sesameAccessControlDevice.event.hub3ActionToggle')
        : '';
  return actionName ? `${name} · ${actionName}` : name;
};
