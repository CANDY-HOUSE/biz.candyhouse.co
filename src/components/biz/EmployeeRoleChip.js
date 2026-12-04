import { useTranslation } from 'react-i18next';
import React, { useState } from 'react';
import { Chip } from '@mui/material';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import { roleLabel } from '@/utils/accessLabels';

/* 成员的一个角色标签。点 × 从底部弹出菜单确认后去掉；只剩一个角色时不能去掉 */
const EmployeeRoleChip = ({ handleCheck, label, rowChipLength }) => {
  const { t } = useTranslation();
  const displayLabel = roleLabel(t, label);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Chip style={{ margin: 1 }} label={displayLabel} onDelete={rowChipLength === 1 ? null : () => setOpen(true)} />
      <ActionMenu open={open} title={displayLabel} onClose={() => setOpen(false)}>
        <ActionMenuItem
          danger
          onClick={() => {
            setOpen(false);
            handleCheck();
          }}
        >
          {t('pages.ir.remote.delete')}
        </ActionMenuItem>
      </ActionMenu>
    </>
  );
};

export default EmployeeRoleChip;
