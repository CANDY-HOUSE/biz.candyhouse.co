import { URLs } from '@/constants/URLs';

// The parent may select the language, never the origin that receives messages.
const params = new URLSearchParams(window.location.search);
const previewOrigin = process.env.NODE_ENV === 'development' && process.env.REACT_APP_STOREFRONT_ORIGIN;
export const storefront =
  params.get('embed') === 'assistant'
    ? { origin: previewOrigin || URLs.url, language: params.get('lang') || 'ja' }
    : null;
