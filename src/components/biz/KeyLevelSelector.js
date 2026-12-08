import { useTranslation } from 'react-i18next';
import React, { useState } from 'react';
import Segmented from '@/components/Segmented';
import { useModalBar } from '@/components/Sheet';

/* 选钥匙的权限（管理员 / 访客，showOwnerOption 时还有所有者）。
 * 放在页面里：选了就告诉页面 onConfirm(level)。
 * 放在全局弹窗里：标题和「确定」在弹窗顶栏，点了才 onConfirm(level, done)，done 结束顶栏的转圈 */
const KeyLevelSelector = ({ onConfirm, showOwnerOption = true }) => {
  const { t } = useTranslation();
  const [level, setLevel] = useState('1');
  const [loading, setLoading] = useState(false);
  const inModal = useModalBar({
    title: t('contacts.keyPermission'),
    confirmLabel: t('deviceMember.opt.ok'),
    busy: loading,
    onConfirm: () => {
      setLoading(true);
      onConfirm(parseInt(level), () => setLoading(false));
    },
  });
  return (
    <Segmented
      fill={inModal}
      value={level}
      options={[
        ...(showOwnerOption ? [{ value: '0', label: t('contacts.ownerKey') }] : []),
        { value: '1', label: t('contacts.managerKey') },
        { value: '2', label: t('contacts.guestKey') },
      ]}
      onChange={(value) => {
        setLevel(value);
        inModal || onConfirm(parseInt(value));
      }}
    />
  );
};

export default KeyLevelSelector;
