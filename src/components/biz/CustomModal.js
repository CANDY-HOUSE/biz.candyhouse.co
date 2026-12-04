import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { Sheet } from '@/components/Sheet';

const ModalBarContext = createContext(null);

/* 弹窗内容把自己的标题和「确定」放到弹窗顶栏（左「取消」、右「确定」，和 Sheet 一样），不在内容里另画按钮。
 * bar: { title, confirmLabel, canConfirm, busy, onConfirm } */
export function useModalBar({ title, confirmLabel, canConfirm = true, busy = false, onConfirm }) {
  const setBar = useContext(ModalBarContext);
  const confirm = useRef(onConfirm);
  confirm.current = onConfirm;
  useEffect(() => {
    setBar({ title, confirmLabel, canConfirm, busy, onConfirm: () => confirm.current() });
  }, [setBar, title, confirmLabel, canConfirm, busy]);
  useEffect(() => () => setBar(null), [setBar]);
}

/* 全局弹窗：各页面用 setModalContent / setCustomModalOpen 往里放内容（表单、选择列表、确认等）。
 * 外壳就是全项目同一个 Sheet；内容用 useModalBar 时按钮在顶栏，否则按钮在内容里、顶栏只有「关闭」。
 * keep：内容必须走完（如付款），点旁边不关、也没有「关闭」 */
const CustomModal = ({ open, keep, onClose, children, title }) => {
  const { modalTitle, setModalTitle } = useContext(GlobalStateContext);
  const [bar, setBar] = useState(null);

  useEffect(() => {
    if (!open) {
      setModalTitle('');
    }
  }, [open]);

  return (
    <Sheet
      open={open}
      title={bar?.title || [modalTitle, title].filter(Boolean).join(' ')}
      maxWidth="sm"
      dismissable={!keep}
      onClose={onClose}
      {...(bar && {
        busy: bar.busy,
        canConfirm: bar.canConfirm,
        confirmLabel: bar.confirmLabel,
        onConfirm: bar.onConfirm,
      })}
    >
      <ModalBarContext.Provider value={setBar}>{children}</ModalBarContext.Provider>
    </Sheet>
  );
};

export default CustomModal;
