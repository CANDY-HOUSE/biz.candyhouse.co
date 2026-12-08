import { useContext, useState } from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { CheckRow } from '@/components/biz/CheckTable';
import { SheetField, SheetLabel, SheetNote, sheetCardSx, useModalBar } from '@/components/Sheet';
import { accessLabel } from '@/utils/accessLabels';
import { gUtils } from '@/utils/gUtils';

const builtInRoles = ['オーナー', 'マネージャー', 'ゲスト'];

// Add a role: a name and the pages the role may open. The popup's top bar carries 「登録」.
// onAdded: called once the role was added.
export default function RoleAdd({ onAdded }) {
  const { gManageEmployee } = useContext(GlobalStateContext);
  const { t } = useTranslation();
  const [role, setRole] = useState('');
  const [tags, setTags] = useState([]);
  const [busy, setBusy] = useState(false);
  const reserved = builtInRoles.includes(role);

  useModalBar({
    title: t('manage.role.addNew'),
    confirmLabel: t('contacts.register'),
    canConfirm: role !== '' && tags.length > 0 && !reserved,
    busy,
    onConfirm: () => {
      setBusy(true);
      gManageEmployee.postTag({ access: tags, tag: role }, (res) => {
        if (res.success) onAdded(res);
        else setBusy(false);
      });
    },
  });

  return (
    <>
      <Box>
        <Box sx={sheetCardSx}>
          <SheetField
            autoFocus
            label={t('manage.role.name')}
            placeholder={t('manage.role.name')}
            disabled={busy}
            value={role}
            onChange={setRole}
          />
        </Box>
        <SheetNote>{reserved && t('manage.role.reservedName')}</SheetNote>
      </Box>
      <Box>
        <SheetLabel>{t('manage.role.viewablePages')}</SheetLabel>
        <Box sx={sheetCardSx}>
          {gUtils.allTags.map((tag) => (
            <CheckRow
              key={tag}
              on={tags.includes(tag)}
              disabled={busy}
              onClick={() =>
                setTags((current) => (current.includes(tag) ? current.filter((it) => it !== tag) : [...current, tag]))
              }
              title={accessLabel(t, tag)}
            />
          ))}
        </Box>
      </Box>
    </>
  );
}
