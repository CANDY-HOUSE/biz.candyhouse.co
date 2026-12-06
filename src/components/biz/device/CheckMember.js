import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SheetText, useModalBar } from '@/components/Sheet';
import RolePicker from './RolePicker';

// The role every user of an uploaded file gets. btnSure(roles, done): add them; done() ends the progress.
const CheckMember = ({ btnSure, tags }) => {
  const { t } = useTranslation();
  const [roles, setRoles] = useState([]);
  const [busy, setBusy] = useState(false);

  useModalBar({
    title: t('contacts.selectRole'),
    confirmLabel: t('contacts.register'),
    canConfirm: roles.length > 0,
    busy,
    onConfirm: () => {
      setBusy(true);
      btnSure(roles, () => setBusy(false));
    },
  });

  return (
    <>
      <SheetText>{t('bizui.checkMember.hint')}</SheetText>
      <RolePicker tags={tags} value={roles} onChange={setRoles} disabled={busy} />
    </>
  );
};
export default CheckMember;
