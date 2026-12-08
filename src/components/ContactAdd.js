import { useContext, useState } from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { SheetAction, SheetField, SheetNote, sheetCardSx, useModalBar } from '@/components/Sheet';
import { isAppHome } from '@/services/deviceService';
import { appQrScanner } from '@/services/appQrScanner';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { biz3utils } from '@/utils/biz3utils';
import { gUtils } from '@/utils/gUtils';

// Add a contact by email or by the other person's QR code. In a popup "登録" is in its top bar; on a page of its own
// (the APP) it is a row under the field. onAdded: called with the reply once the request is over.
export default function ContactAdd({ onAdded }) {
  const { t } = useTranslation();
  const { gStripe, gManageEmployee, setSnackbarValue } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const [mail, setMail] = useState('');
  const [busy, setBusy] = useState(false);
  const canAdd = gUtils.isValidEmail(mail);

  const add = (contact) => {
    setBusy(true);
    gManageEmployee.addEmployee([{ ...contact, companyID: gStripe.customerInfo.companyID }], (res) => {
      setBusy(false);
      if (res.success) setMail('');
      onAdded?.(res);
    });
  };
  const addByMail = () => canAdd && !busy && add({ employeeEmail: mail, employeeName: '', tag: [] });
  const addByQr = (userInfo) => {
    if (userInfo) add(userInfo);
    else setSnackbarValue({ open: true, msg: t('appHome.unsupportedQr') });
  };
  // In the app the scanner offers camera and photo picker itself; a browser picks a picture of the code.
  const scanQr = (event) => {
    if (!isAppHome) return;
    event.preventDefault();
    appQrScanner
      .open()
      .then((value) => value !== null && addByQr(biz3utils.parseUserQrcode(value)))
      .catch((error) => operationFailed('components/ContactAdd.scanQr', error));
  };
  const pickQr = (event) => {
    const input = event.target;
    biz3utils.readQrcodeUrl(input.files[0], (error, text) => {
      input.value = '';
      if (error) operationFailed('components/ContactAdd.pickQr', error, t('contacts.qrReadFailed'));
      else addByQr(biz3utils.parseUserQrcode(text));
    });
  };

  const inSheet = useModalBar({
    title: t('appHome.addContacts'),
    confirmLabel: t('contacts.register'),
    canConfirm: canAdd,
    busy,
    onConfirm: addByMail,
  });

  return (
    <>
      <Box>
        <Box sx={sheetCardSx}>
          <SheetField
            autoFocus
            type="email"
            label={t('contacts.email')}
            placeholder={t('contacts.email')}
            inputProps={{ inputMode: 'email', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false }}
            disabled={busy}
            value={mail}
            onChange={setMail}
            onEnter={addByMail}
          />
        </Box>
        <SheetNote>{t('deviceMember.findFriendHint')}</SheetNote>
      </Box>
      <Box sx={sheetCardSx}>
        {!inSheet && (
          <SheetAction disabled={!canAdd || busy} onClick={addByMail}>
            {t('contacts.register')}
          </SheetAction>
        )}
        <SheetAction component="label" disabled={busy} onClick={scanQr}>
          {t('contacts.addByQr')}
          <input type="file" hidden onChange={pickQr} />
        </SheetAction>
      </Box>
    </>
  );
}
