import { useCallback, useContext, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import { NameSheet } from '@/components/Sheet';
import { GlobalStateContext } from '@/context/GlobalContextProvider';

/**
 * 长按按键：先弹底部菜单（改名 / 删除），点改名再弹只有一行的弹窗。和全项目别处的「菜单 → 改名」是同一个走法。
 * 名称没改或为空时「保存」按不了；重名时弹提示、弹窗不关；保存失败时弹窗也不关。该按键不支持改名时菜单里的「改名」按不了，
 * 原因写在菜单标题下面。「删除」直接删除，不二次确认。
 *
 * @param {function} p.onRename    (item, name, done) => void   名称已去掉首尾空格、不为空、不重名；改完调用 done(success)
 * @param {function} p.onDelete    (item) => void
 * @param {function} p.canRename   (item) => boolean   返回 false 时不能改名（空调的组合控件）
 * @param {function} p.getName     (item) => string    输入框里的初始名称
 * @param {function} p.isNameTaken (item, name) => boolean  可选，同一遥控器里已有同名按键
 * @returns {{ openMenu: (item) => void, menuElement: React.ReactNode }}
 */
export const useKeyEditMenu = ({ onRename, onDelete, canRename = () => true, getName, isNameTaken }) => {
  const { t } = useTranslation();
  const { setSnackbarValue } = useContext(GlobalStateContext);
  // step：'menu' 底部菜单；'rename' 改名弹窗；null 都关着（内容留着，关闭动画期间不变）
  const [state, setState] = useState({ step: null, item: null, name: '', initial: '' });
  const [busy, setBusy] = useState(false);
  const latest = useRef({});
  latest.current = { getName, canRename };

  const openMenu = useCallback((item) => {
    const initial = latest.current.getName ? latest.current.getName(item) : item?.title || '';
    setState({ step: 'menu', item, name: initial, initial });
  }, []);
  const close = () => setState((prev) => ({ ...prev, step: null }));

  const { step, item, name, initial } = state;
  const editable = item ? canRename(item) : false;
  const trimmed = name.trim();
  const changed = trimmed !== initial.trim();
  const canSave = editable && changed && !!trimmed;

  const handleSave = () => {
    if (!canSave || busy) return;
    if (isNameTaken?.(item, trimmed)) {
      setSnackbarValue({ open: true, severity: 'warning', msg: t('pages.ir.remote.nameDuplicate') });
      return;
    }
    setBusy(true);
    onRename(item, trimmed, (success) => {
      setBusy(false);
      if (success) close();
    });
  };

  const handleDelete = () => {
    close();
    onDelete(item);
  };

  const menuElement = (
    <>
      <ActionMenu
        open={step === 'menu'}
        title={editable || !item ? initial : `${initial}\n${t('pages.ir.remote.cannotRename')}`}
        onClose={close}
      >
        <ActionMenuItem disabled={!editable} onClick={() => setState((prev) => ({ ...prev, step: 'rename' }))}>
          {t('pages.ir.remote.editKey')}
        </ActionMenuItem>
        <ActionMenuItem danger onClick={handleDelete}>
          {t('pages.ir.remote.delete')}
        </ActionMenuItem>
      </ActionMenu>
      <NameSheet
        open={step === 'rename'}
        title={t('pages.ir.remote.editKey')}
        value={name}
        canConfirm={canSave}
        busy={busy}
        onChange={(value) => setState((prev) => ({ ...prev, name: value }))}
        onClose={close}
        onConfirm={handleSave}
      />
    </>
  );

  return { openMenu, menuElement };
};
