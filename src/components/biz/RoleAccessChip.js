import React, { useContext } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { Chip } from '@mui/material';
import { AccessLabel } from '@/utils/accessLabels';

/* 角色能看的一个页面。点 × 直接去掉（旁边的 + 可以随时加回来） */
const RoleAccessChip = ({ handleCheck, label, isShowAdd }) => {
  const { gStripe } = useContext(GlobalStateContext);
  if (!gStripe.customerInfo.access) return null;
  return (
    <Chip style={{ margin: 1 }} label={<AccessLabel id={label} />} onDelete={isShowAdd ? handleCheck : undefined} />
  );
};

export default RoleAccessChip;
