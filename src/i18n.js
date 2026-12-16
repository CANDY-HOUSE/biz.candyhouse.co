import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { isAppHome } from './services/deviceService';
import { storefront } from './services/storefront';

// Each language is the namespace files under <lang>/; a file holds only the namespace it is named after.
const bundle = (files) => Object.assign({}, ...files.keys().map((file) => files(file)));

export const languages = [
  { code: 'ja', label: '日本語' },
  { code: 'en', label: 'English' },
  { code: 'zh-CN', label: '简体中文' },
  { code: 'zh-TW', label: '繁體中文' },
];
const supported = languages.map((language) => language.code);
const languageKey = 'bizLanguage';

export const normalizeLanguage = (language) => {
  const locale = (language || '').replace(/_/g, '-');
  if (/^zh(?:-|$)/i.test(locale)) return /-(?:Hant|TW|HK|MO)(?:-|$)/i.test(locale) ? 'zh-TW' : 'zh-CN';
  const base = locale.split('-')[0].toLowerCase();
  return supported.includes(base) ? base : null;
};

const storage = {
  get: () => {
    try {
      return localStorage.getItem(languageKey);
    } catch {
      return null;
    }
  },
  set: (value) => {
    try {
      localStorage.setItem(languageKey, value);
    } catch {
      /* Without storage the choice lasts for this page only. */
    }
  },
};

const systemLanguage = (fallback) =>
  (navigator.languages?.length ? navigator.languages : [navigator.language]).map(normalizeLanguage).find(Boolean) ||
  fallback;

const browserLanguage = () => {
  const chosen = storage.get();
  return supported.includes(chosen) ? chosen : systemLanguage('ja');
};

// Earlier builds cached the detected browser language here without the user choosing it.
const clearLegacyCache = () => {
  try {
    localStorage.removeItem('i18nextLng');
  } catch {
    /* ignore */
  }
  document.cookie = 'i18next=; path=/; max-age=0';
};

// The embedded assistant follows the storefront, independently of this browser's Biz language.
const storeLanguage = storefront && (normalizeLanguage(storefront.language) || 'en');
if (!isAppHome && !storefront) clearLegacyCache();

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: bundle(require.context('./i18n/en', false, /\.json$/)) },
    ja: { translation: bundle(require.context('./i18n/ja', false, /\.json$/)) },
    'zh-CN': { translation: bundle(require.context('./i18n/zh-CN', false, /\.json$/)) },
    'zh-TW': { translation: bundle(require.context('./i18n/zh-TW', false, /\.json$/)) },
  },
  lng: storeLanguage || (isAppHome ? systemLanguage('en') : browserLanguage()),
  fallbackLng: isAppHome ? 'en' : 'ja',
  supportedLngs: supported,
  interpolation: {
    escapeValue: false,
  },
});

document.documentElement.lang = i18n.language;
i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language;
});

if (!storefront && isAppHome) {
  window.addEventListener('languagechange', () => i18n.changeLanguage(systemLanguage('en')));
} else if (!storefront) {
  window.addEventListener('storage', (event) => {
    if (event.key === languageKey) i18n.changeLanguage(browserLanguage());
  });
}

// 保留進行中的對話時即時切換介面語言。伺服器產生的紀錄文字會在下一次連線切換。
export const chooseLanguage = (language, { reload = true } = {}) => {
  if (!supported.includes(language) || language === i18n.language) return;
  storage.set(language);
  if (reload) window.location.reload();
  else return i18n.changeLanguage(language);
};

export default i18n;
