import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { onNativeEvent, requestNative } from '@/services/appBridge';
import { Sheet, SheetText } from './Sheet';
import { reportFailure } from '@/services/operationFailure';

// Amplify build variable; set to 'off' and redeploy to skip the disclosure.
const disclosureEnabled = process.env.REACT_APP_LOCATION_DISCLOSURE !== 'off';

// Store review requires this prominent disclosure before the first location prompt; the system prompt stays native.
export default function AppLocationDisclosure() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // Mounted outside GlobalContextProvider, so the failure goes to the app-wide reporter.
  const failed = (error) => reportFailure('components/AppLocationDisclosure', error);

  useEffect(
    () =>
      onNativeEvent(({ type }) => {
        if (type !== 'locationDisclosure') return;
        if (disclosureEnabled) setOpen(true);
        else requestNative('locationDisclosure', { accepted: true }).catch(failed);
      }),
    []
  );

  const answer = (accepted) => {
    setOpen(false);
    requestNative('locationDisclosure', { accepted }).catch(failed);
  };

  return (
    <Sheet
      open={open}
      title={t('locationDisclosure.title')}
      confirmLabel={t('locationDisclosure.continue')}
      dismissable={false}
      onClose={() => answer(false)}
      onConfirm={() => answer(true)}
    >
      <SheetText>{t('locationDisclosure.message')}</SheetText>
    </Sheet>
  );
}
