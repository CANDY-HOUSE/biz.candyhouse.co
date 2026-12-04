import { useTranslation } from 'react-i18next';
import React, { useState } from 'react';
import { IconButton } from '@mui/material';
import DeleteIcon from '@mui/icons-material/DeleteOutlineRounded';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import { ios } from '@/theme/appHomeStyle';

/* 表格一行里的删除：点垃圾桶（不触发这一行的点击），从底部弹出菜单确认 */
const DeleteMenuButton = ({ onDelete }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const stop = (event) => event.stopPropagation();

  return (
    <>
      <IconButton
        aria-label={t('pages.ir.remote.delete')}
        onClick={(event) => {
          stop(event);
          setOpen(true);
        }}
        onMouseDown={stop}
        onMouseUp={stop}
      >
        <DeleteIcon fontSize="small" sx={{ color: ios.red }} />
      </IconButton>
      <ActionMenu open={open} onClose={() => setOpen(false)}>
        <ActionMenuItem
          danger
          onClick={(event) => {
            setOpen(false);
            onDelete(event);
          }}
        >
          {t('pages.ir.remote.delete')}
        </ActionMenuItem>
      </ActionMenu>
    </>
  );
};

export default DeleteMenuButton;
