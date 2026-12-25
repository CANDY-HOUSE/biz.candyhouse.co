import { Cmac } from '@/utils/Cmac';

// 访客钥匙的 secretKey 是前 16 位为 0 的编号，真正的密钥只在云端。全 0 是没有密钥的占位，不是访客钥匙。
export const isGuestKey = (secretKey) => /^0{16}(?!0{16}$)/.test(secretKey);

// 访客钥匙只能用蓝牙开关锁，不签网关指令。
export async function signCommand(secretKey) {
  if (isGuestKey(secretKey))
    throw Object.assign(new Error('Guest keys only work over Bluetooth'), { code: 'guest_key', local: true });
  return Cmac.cmacTime(secretKey);
}
