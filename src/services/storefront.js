import { URLs } from '@/constants/URLs';

const params = new URLSearchParams(window.location.search);
const previewOrigin = process.env.NODE_ENV === 'development' && process.env.REACT_APP_STOREFRONT_ORIGIN;
export const storefront = params.get('embed') === 'assistant' ? { language: params.get('lang') || 'ja' } : null;

// 只信任父視窗實際發訊的來源。語言與網址參數都不能決定店別。
export function storeForOrigin(origin) {
  if (previewOrigin) return origin === previewOrigin ? 'jp' : null;
  if (origin === URLs.url) return 'jp';
  if (origin === 'https://candyhouse.co') return 'global';
  return null;
}
