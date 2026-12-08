import { ModalSheet } from '@/components/Sheet';

/* 全局弹窗：各页面用 setModalContent / setCustomModalOpen 往里放内容（表单、选择列表、确认等）。
 * 外壳就是全项目同一个 Sheet（ModalSheet），标题由内容用 useModalBar 给 */
const CustomModal = ({ open, onClose, children }) => (
  <ModalSheet open={open} maxWidth="sm" onClose={onClose}>
    {children}
  </ModalSheet>
);

export default CustomModal;
