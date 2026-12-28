import { pickText } from '@/utils/localText';

/* 按名称排：用界面语言的排序规则（中文按拼音首字母），名称里的数字按大小；pinned 的排最前（默认那个） */
export const sortByName = (items, language, pinned = () => false) => {
  const collator = new Intl.Collator(language, { numeric: true });
  return [...items].sort(
    (a, b) => pinned(b) - pinned(a) || collator.compare(pickText(a.name, language), pickText(b.name, language))
  );
};
