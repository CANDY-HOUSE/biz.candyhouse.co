import React, { useContext, useState } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { IconButton } from '@mui/material';
import AddCircleIcon from '@mui/icons-material/AddCircle';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import { AccessLabel, RoleLabel } from '@/utils/accessLabels';
import { ios } from '@/theme/appHomeStyle';

/* 给角色再加一个能看的页面：点 +，从底部弹出菜单选 */
export default function TagAccessAdd({ tag, changeSingleAccess, appAccessTags }) {
  const { gStripe } = useContext(GlobalStateContext);
  const [open, setOpen] = useState(false);
  const options = appAccessTags.filter((option) => !tag.access.includes(option) && option !== '権限なし');

  return (
    <>
      <IconButton size="small" onClick={() => setOpen(true)}>
        <AddCircleIcon sx={{ color: ios.secondaryLabel }} />
      </IconButton>
      <ActionMenu open={open} title={<RoleLabel tag={tag.tag} />} onClose={() => setOpen(false)}>
        {options.map((option) => (
          <ActionMenuItem
            key={option}
            onClick={() => {
              setOpen(false);
              changeSingleAccess({ ...tag, access: [...tag.access, option] }, gStripe.customerInfo.companyID);
            }}
          >
            <AccessLabel id={option} />
          </ActionMenuItem>
        ))}
      </ActionMenu>
    </>
  );
}
