import { useState } from 'react';

// 本機編輯立即反映在畫面與助理提議上。設備或帳號資料更新後，同一次渲染就採用新值。
export default function useDisplayedValue(value, id) {
  const [edit, setEdit] = useState(null);
  if (edit && (edit.id !== id || !Object.is(edit.from, value))) setEdit(null);
  return [edit?.next ?? value, (next) => setEdit({ id, from: value, next })];
}
