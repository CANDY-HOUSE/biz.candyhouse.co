import { isAppHome } from '@/services/deviceService';

/* 手机上（APP 和手机浏览器）芝麻市集的入口只给本司成员看；电脑浏览器不限制 */
const STAFF_EMAIL_DOMAINS = ['@candyhouse.co', '@cn.candyhouse.co'];
const onPhone = isAppHome || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

export const marketEntryVisible = (email) => {
  if (!onPhone) return true;
  const lower = (email || '').toLowerCase();
  return STAFF_EMAIL_DOMAINS.some((domain) => lower.endsWith(domain));
};
