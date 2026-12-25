import { Cmac } from '@/utils/Cmac';

// 访客钥匙的 secretKey 是前 16 位为 0 的编号，真正的密钥只在云端。全 0 是没有密钥的占位，不是访客钥匙。
export const isGuestKey = (secretKey) => /^0{16}(?!0{16}$)/.test(secretKey);

// 访客钥匙在本地签不了，开关锁走 lockCommandAuth。
export async function signCommand(secretKey) {
  if (isGuestKey(secretKey))
    throw Object.assign(new Error('Guest keys only work over Bluetooth'), { code: 'guest_key', local: true });
  return Cmac.cmacTime(secretKey);
}

// 开关锁指令的凭证。访客钥匙只提交编号，能否经网关开关锁由云端决定，允许时由云端代签。
export const lockCommandAuth = async (secretKey) =>
  isGuestKey(secretKey) ? { guestKeyId: secretKey } : { sign: await signCommand(secretKey) };
