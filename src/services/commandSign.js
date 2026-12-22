import { Cmac } from '@/utils/Cmac';
import { signGuestKey } from './appOperations';

const GUEST_KEY_PREFIX = '0000000000000000';

// 访客钥匙的 secretKey 只是编号，真正的密钥只在云端，本地签名锁不会认。
export async function signCommand(deviceUUID, secretKey) {
  if (!secretKey.startsWith(GUEST_KEY_PREFIX)) return Cmac.cmacTime(secretKey);
  const signed = await signGuestKey(deviceUUID, secretKey, Cmac.timeToken());
  return signed.substring(0, 8);
}
