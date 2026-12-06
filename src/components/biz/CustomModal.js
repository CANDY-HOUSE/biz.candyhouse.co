import { ModalSheet } from '@/components/Sheet';

/* 全局弹窗：各页面用 setModalContent / setCustomModalOpen 往里放内容（表单、选择列表、确认等）。
 * 外壳就是全项目同一个 Sheet（ModalSheet），标题由内容用 useModalBar 给。
 * keep：内容必须走完（如付款），点旁边不关、也没有「关闭」 */
const CustomModal = ({ open, keep, onClose, children }) => (
  <ModalSheet open={open} maxWidth="sm" dismissable={!keep} onClose={onClose}>
    {children}
  </ModalSheet>
);

export default CustomModal;
