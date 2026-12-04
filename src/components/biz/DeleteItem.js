import React from 'react';
import DeleteIcon from '@mui/icons-material/DeleteOutlineRounded';
import { IconButton } from '@mui/material';
import Hider from '@/components/biz/Hider';
import DeleteMenuButton from '@/components/biz/DeleteMenuButton';

/* Owner 那一行不能删：垃圾桶是灰的、点不了；其他行点了从底部弹出菜单确认 */
export default function DeleteItem({ handleCheck, employeeRole }) {
  return (
    <Hider show={employeeRole === 'Owner'}>
      <IconButton size="small" disabled>
        <DeleteIcon fontSize="small" />
      </IconButton>
      <DeleteMenuButton onDelete={() => handleCheck()} />
    </Hider>
  );
}
