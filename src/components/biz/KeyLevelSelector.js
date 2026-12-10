import { useTranslation } from 'react-i18next';
import React, { useContext, useState } from 'react';
import { Box } from '@mui/material';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import Segmented from '@/components/Segmented';
import { SheetLabel, useModalBar } from '@/components/Sheet';
import { CmDataPicker } from '@/components/biz/device/CmDataPicker';

const GUEST = '2';
const toSeconds = (date) => Math.floor(date / 1000);

/* 有效时间是公司空间的收费功能，个人空间不开放 */
export const useGuestValidTimeAllowed = () => !useContext(GlobalStateContext).gStripe.customerInfo.isSesameApp;

/* 访客钥匙的有效时间。value：null 是随时可用，临时使用时是 { startTime, endTime }（秒）；onChange 给出新的 value */
export const GuestValidTime = ({ value, onChange, fill }) => {
  const { t } = useTranslation();
  return (
    <>
      <Segmented
        fill={fill}
        value={Boolean(value)}
        options={[
          { value: false, label: t('contacts.alwaysAvailable') },
          { value: true, label: t('manage.share.temporary') },
        ]}
        onChange={(temporary) => onChange(temporary ? {} : null)}
      />
      {value && (
        <CmDataPicker callTime={(start, end) => onChange({ startTime: toSeconds(start), endTime: toSeconds(end) })} />
      )}
    </>
  );
};

/* 选钥匙的权限（管理员 / 访客，showOwnerOption 时还有所有者）。
 * 放在页面里：选了就告诉页面 onConfirm(level)。
 * 放在全局弹窗里：标题和「确定」在弹窗顶栏，公司空间选访客时下面多一段有效时间，
 * 点了才 onConfirm(level, done, validTime)，done 结束顶栏的转圈，validTime 见 GuestValidTime */
const KeyLevelSelector = ({ onConfirm, showOwnerOption = true }) => {
  const { t } = useTranslation();
  const validTimeAllowed = useGuestValidTimeAllowed();
  const [level, setLevel] = useState('1');
  const [validTime, setValidTime] = useState(null);
  const [loading, setLoading] = useState(false);
  const timed = level === GUEST && validTimeAllowed;
  const inModal = useModalBar({
    title: t('contacts.keyPermission'),
    confirmLabel: t('deviceMember.opt.ok'),
    busy: loading,
    onConfirm: () => {
      setLoading(true);
      onConfirm(parseInt(level), () => setLoading(false), timed ? validTime : null);
    },
  });
  return (
    <>
      <Segmented
        fill={inModal}
        value={level}
        options={[
          ...(showOwnerOption ? [{ value: '0', label: t('contacts.ownerKey') }] : []),
          { value: '1', label: t('contacts.managerKey') },
          { value: GUEST, label: t('contacts.guestKey') },
        ]}
        onChange={(value) => {
          setLevel(value);
          inModal || onConfirm(parseInt(value));
        }}
      />
      {inModal && timed && (
        <Box>
          <SheetLabel>{t('manage.share.setValidTime')}</SheetLabel>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <GuestValidTime fill value={validTime} onChange={setValidTime} />
          </Box>
        </Box>
      )}
    </>
  );
};

export default KeyLevelSelector;
