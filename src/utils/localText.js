/* 界面语言对应名称 / 简介里的哪个键（ja / en / zh-CN / zh-TW） */
export const textLang = (language) => {
  const lang = String(language || '');
  return /^zh/i.test(lang) ? (/TW|Hant|HK|MO/i.test(lang) ? 'zh-TW' : 'zh-CN') : lang.slice(0, 2).toLowerCase();
};

/* 服务端的名称 / 简介按 ja / en / zh-CN / zh-TW 给，按界面语言取，没有就退到英文、日文 */
export const pickText = (texts, language) =>
  texts?.[textLang(language)] || texts?.en || texts?.ja || Object.values(texts || {})[0] || '';
