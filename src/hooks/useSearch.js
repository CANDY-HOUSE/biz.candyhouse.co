import { useMemo, useRef, useState } from 'react';

// The one text-matching rule for search boxes: ignores case and full-/half-width forms
// (Ｐｒｏ = pro, ﾊﾌﾞ = ハブ), so text typed through a Japanese or Chinese input method still matches.
const fold = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .toLowerCase();

/** Whether the text (or any of the texts) contains the query; an empty query matches everything. */
export const textMatches = (text, query) => fold([].concat(text).join('\n')).includes(fold(query));

/**
 * Search within a list a page already holds (the box itself is DataSearch).
 * Only the query is kept; the rows are computed from the list every time, so a data update
 * (device state push, refetch) can never throw the search away while the box still shows it.
 *
 * @param {Array} items  the whole list
 * @param {(item) => string | Array<string | undefined>} textOf  the text(s) of an item to search in
 * @returns {{ rows: Array, query: string, setQuery: (text: string) => void }}  pass setQuery to DataSearch
 */
export default function useSearch(items, textOf) {
  const [query, setQuery] = useState('');
  const textOfRef = useRef(textOf);
  textOfRef.current = textOf;
  const rows = useMemo(
    () => (fold(query) ? items.filter((item) => textMatches(textOfRef.current(item), query)) : items),
    [items, query]
  );
  return { rows, query, setQuery };
}
