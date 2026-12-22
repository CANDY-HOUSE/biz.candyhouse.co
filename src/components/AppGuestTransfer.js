import { useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Box } from '@mui/material';
import { gConfig } from '@/constants/gConfig';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { isGuestAppSession } from '@/services/appSession';
import { claimGuestDevices, guestDevices } from '@/services/guestDevices';
import { Sheet, SheetText } from './Sheet';

const askedKey = 'appGuestTransferAsked';

// 登入不自動認領訪客裝置：登入後問一次，之後由「我」頁的入口再開。
export default function AppGuestTransfer() {
  const { t } = useTranslation();
  const { gAuth, gStripe } = useContext(GlobalStateContext);
  const { subUUID, isAnonymous, employeeEmail } = gStripe.customerInfo;
  const signedIn = gAuth.loginState === gConfig.loginState.login && !isGuestAppSession() && !isAnonymous;
  const [transfer, setTransfer] = useState(null);

  useEffect(() => {
    if (!signedIn || !subUUID || !employeeEmail) return;
    const ask = () => {
      const items = guestDevices().filter((item) => !item.target);
      if (items.length) setTransfer({ target: subUUID, items });
      return items.length;
    };
    if (localStorage.getItem(askedKey) !== subUUID && ask()) localStorage.setItem(askedKey, subUUID);
    window.addEventListener('app-guest-transfer', ask);
    return () => window.removeEventListener('app-guest-transfer', ask);
  }, [signedIn, subUUID, employeeEmail]);

  const confirmTransfer = () => {
    setTransfer(null);
    claimGuestDevices(transfer.target);
    window.dispatchEvent(new Event('app-keys-sync'));
  };

  return (
    <Sheet
      page
      open={!!transfer && transfer.target === subUUID && signedIn}
      title={t('setting.transferGuestDevices')}
      confirmLabel={t('bizui.common.confirm')}
      onClose={() => setTransfer(null)}
      onConfirm={confirmTransfer}
    >
      {transfer && (
        <>
          <SheetText>{t('setting.transferGuestConfirm', { email: employeeEmail })}</SheetText>
          <Box sx={{ overflowWrap: 'anywhere' }}>
            {transfer.items.map((item) => (
              <SheetText key={item.deviceUUID}>{item.deviceName || item.deviceUUID}</SheetText>
            ))}
          </Box>
        </>
      )}
    </Sheet>
  );
}
