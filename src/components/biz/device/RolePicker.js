import { useContext } from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { CheckRow } from '@/components/biz/CheckTable';
import { sheetCardSx } from '@/components/Sheet';
import { roleLabel } from '@/utils/accessLabels';

// The roles a new user can be given, as a pick list. value / onChange: the picked role names.
// Nobody is made owner here, and only someone who manages users can make a manager.
// ゲスト stands alone: picking it drops the others, picking another drops it.
export default function RolePicker({ tags, value, onChange, disabled }) {
  const { t } = useTranslation();
  const { gStripe } = useContext(GlobalStateContext);
  const managesUsers = gStripe.customerInfo.access?.includes('ユーザー');
  const roles = tags
    .filter((role) => role.tag !== 'オーナー' && (managesUsers || role.tag !== 'マネージャー'))
    .sort((a, b) => b.access.length - a.access.length);
  const toggle = (tag) =>
    onChange(
      value.includes(tag)
        ? value.filter((it) => it !== tag)
        : tag === 'ゲスト'
          ? [tag]
          : [...value.filter((it) => it !== 'ゲスト'), tag]
    );
  return (
    <Box sx={sheetCardSx}>
      {roles.map(({ tag }) => (
        <CheckRow
          key={tag}
          on={value.includes(tag)}
          disabled={disabled}
          onClick={() => toggle(tag)}
          title={roleLabel(t, tag)}
        />
      ))}
    </Box>
  );
}
