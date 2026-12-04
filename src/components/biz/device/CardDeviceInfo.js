import React, { useState } from 'react';
import { Box, ButtonBase, IconButton, Typography } from '@mui/material';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import AddIcon from '@mui/icons-material/AddRounded';
import DeleteIcon from '@mui/icons-material/DeleteOutlineRounded';
import BackButton from '@/components/BackButton';
import EditableText from '../../EditableText';
import EditMark from '@/components/EditMark';
import { useTranslation } from 'react-i18next';
import { wordLabel } from '@/constants/wordConfig';
import { groupLabelSx } from '@/components/SettingsGroup';
import { sheetCardSx } from '@/components/Sheet';
import { ios } from '@/theme/appHomeStyle';
import { tableGroundSx, tableInsetSx, tableTitleSx } from './tableSkin';

/* 卡片 / 暗证番号的详情页（一张卡在哪几台认证机器上、叫什么名字）。
 * 样子和列表页是一套：灰底上一组组圆角卡片，每组上面一行小字标题，行与行之间细线。 */

const rowSx = { display: 'flex', alignItems: 'center', gap: '12px', minHeight: 52, px: '16px', py: '6px' };
const rowLabelSx = { flexShrink: 0, fontSize: 16, color: ios.label };
const rowValueSx = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  justifyContent: 'flex-end',
  fontSize: 16,
  color: ios.secondaryLabel,
};

/* 一组：上面的小字标题 + 一张卡片 */
export function DetailGroup({ header, children }) {
  return (
    <Box sx={{ ...tableInsetSx, mt: '16px' }}>
      {header && <Typography sx={{ ...groupLabelSx, pb: '6px' }}>{header}</Typography>}
      <Box sx={sheetCardSx}>{children}</Box>
    </Box>
  );
}

/* 一行：左边是什么，右边是值（可以放可编辑的文字） */
export function DetailRow({ label, children, onClick }) {
  return (
    <Box sx={{ ...rowSx, ...(onClick && { cursor: 'pointer' }) }} onClick={onClick}>
      <Typography sx={rowLabelSx}>{label}</Typography>
      <Box sx={rowValueSx}>{children}</Box>
    </Box>
  );
}

/* 详情页的外壳：灰底，最上面返回 + 标题 */
export function DetailPage({ title, onBack, children }) {
  return (
    <Box sx={tableGroundSx}>
      <Box sx={{ ...tableInsetSx, display: 'flex', alignItems: 'center', minHeight: 48 }}>
        <BackButton size="small" onClick={onBack} />
        {title && <Typography sx={{ ...tableTitleSx, minWidth: 0, overflowWrap: 'anywhere' }}>{title}</Typography>}
      </Box>
      {children}
    </Box>
  );
}

const InfoItem = ({ label, value, onEdit, onDelete, onAdd }) => {
  const { t } = useTranslation();
  const labelText = wordLabel(t, label);
  const [deleteIndex, setDeleteIndex] = useState(null);

  const handleConfirmDelete = () => {
    const index = deleteIndex;
    setDeleteIndex(null);
    onDelete(label, index);
  };

  /* 一个值：点整行去改 */
  if (typeof value === 'string') {
    return (
      <DetailGroup>
        <DetailRow label={labelText} onClick={onEdit ? () => onEdit(label, value) : undefined}>
          <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {value}
          </Box>
          {onEdit && <EditMark />}
        </DetailRow>
      </DetailGroup>
    );
  }

  /* 一组认证机器：每台一行（这台上的名字可以改，多于一台时可以从某台删掉），最后一行是再加一台 */
  if (Array.isArray(value)) {
    return (
      <DetailGroup header={labelText}>
        {value.map((item, index) => (
          <Box key={index} sx={rowSx}>
            <Typography sx={{ ...rowLabelSx, flex: '0 1 45%', minWidth: 0, overflowWrap: 'anywhere' }}>
              {item.title}
            </Typography>
            <Box sx={rowValueSx}>
              <EditableText
                initialValue={item.value}
                placeHolder={t('bizui.common.notSet')}
                onSave={(newValue, callback) => onEdit(label, newValue, index, callback)}
              />
            </Box>
            {value.length > 1 && onDelete && (
              <IconButton
                size="small"
                aria-label={t('bizui.common.delete')}
                onClick={() => setDeleteIndex(index)}
                sx={{ flexShrink: 0, mr: '-6px', color: ios.red }}
              >
                <DeleteIcon sx={{ fontSize: 22 }} />
              </IconButton>
            )}
          </Box>
        ))}
        <ButtonBase
          disabled={!onAdd}
          onClick={() => onAdd(label)}
          sx={{ ...rowSx, width: '100%', justifyContent: 'flex-start', gap: '6px', fontSize: 16, color: ios.tint }}
        >
          <AddIcon sx={{ fontSize: 22 }} />
          {t('bizui.table.linkOtherDevices')}
        </ButtonBase>

        {/* 删除确认 */}
        <ActionMenu open={deleteIndex !== null} title={value[deleteIndex]?.title} onClose={() => setDeleteIndex(null)}>
          <ActionMenuItem danger onClick={handleConfirmDelete}>
            {t('bizui.common.delete')}
          </ActionMenuItem>
        </ActionMenu>
      </DetailGroup>
    );
  }

  return null;
};

const CardInfoDisplay = ({ data, onEdit, onDelete, onAdd }) =>
  Object.entries(data).map(([key, value], index) => (
    <InfoItem key={index} label={key} value={value} onEdit={onEdit} onDelete={onDelete} onAdd={onAdd} />
  ));

export default CardInfoDisplay;
