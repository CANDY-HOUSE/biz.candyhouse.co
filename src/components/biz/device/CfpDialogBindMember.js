import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Sheet } from '@/components/Sheet';
import { CfpBindMM } from './CfpBindMember';

/* 給卡片選持有人：每次打開從現在的持有人（defaultVal）開始；清空是解除綁定。沒改動時右上角按不了。
 * 有沒有改動跟卡片上記的持有人（ownerSubUUID）比：持有人已不在成員名單裡時 defaultVal 是空的，仍要能清掉 */
export const CfpDgBindMember = ({ mOpen, handleClose, handleSure, defaultVal, ownerSubUUID }) => {
  const { t } = useTranslation();
  const [mm, setMm] = useState(defaultVal);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (mOpen) setMm(defaultVal);
  }, [mOpen, defaultVal]);
  return (
    <Sheet
      open={mOpen}
      title={t('bizui.bindMember.title')}
      busy={busy}
      canConfirm={(mm?.subUUID || '') !== (ownerSubUUID || '')}
      onClose={handleClose}
      onConfirm={() => {
        setBusy(true);
        handleSure(mm, () => setBusy(false));
      }}
    >
      <CfpBindMM defaultVal={defaultVal} callBindMm={setMm} />
    </Sheet>
  );
};
