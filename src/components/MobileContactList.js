import React from 'react';
import { Box, List, ListItem, Typography } from '@mui/material';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { useTranslation } from 'react-i18next';
import { isAppHome } from '@/services/deviceService';
import { ios, appSectionLabelSx, hoverSx, hairline } from '@/theme/appHomeStyle';
import ListEmpty from '@/components/ListEmpty';
import { listSearchSx } from '@/services/appNavigation';
import { DataSearch } from './biz/device/DataSearch';
import Avatar from '@mui/material/Avatar';
import { VerticalSortable, useSortableRow, arrayMove } from './VerticalSortable';
import { ContactsNavIcon } from './biz/layout/navIcons';

export const ContactsEmpty = ({ loading, onAdd }) => (
  <ListEmpty loading={loading} onAdd={onAdd}>
    <ContactsNavIcon size={96} />
  </ListEmpty>
);

/**
 * 連絡先的一列：頭像、姓名。連絡先清單和客服世界地圖的裝置卡片畫的是同一列。其餘屬性交給 ListItem。
 * @param {{ employeeName?: string }} user
 * @param {React.ReactNode} [detail] 姓名下方的一行小字（e-mail）
 * @param {React.ReactNode} [trailing] 行尾的內容，取代箭頭
 * @param {Function} [onClick] 給了才是可以點的列
 */
export const ContactRow = ({ rowRef, user, detail, trailing, selected, isDragging, onClick, ...row }) => {
  return (
    <ListItem
      ref={rowRef}
      {...row}
      onClick={onClick}
      sx={{
        minHeight: 64,
        pl: '16px',
        pr: '12px',
        bgcolor: selected ? ios.tintFill : ios.card,
        position: 'relative',
        zIndex: isDragging ? 1 : undefined,
        borderRadius: isDragging ? '14px' : 0,
        boxShadow: isDragging ? '0 8px 24px rgba(0,0,0,0.14)' : 'none',
        ...(onClick && {
          cursor: 'pointer',
          '&:active': { bgcolor: isDragging ? ios.card : ios.pressedCard },
          ...hoverSx({ bgcolor: isDragging ? ios.card : ios.background }),
        }),
        '&:not(:last-of-type)::after': {
          content: '""',
          position: 'absolute',
          left: 72,
          right: 0,
          bottom: 0,
          height: '1px',
          borderBottom: hairline,
        },
      }}
    >
      <Avatar
        variant="circular"
        sx={{
          width: 42,
          height: 42,
          mr: '14px',
          background: 'linear-gradient(180deg, #A5ABB8 0%, #858994 100%)',
          color: '#fff',
          fontSize: 18,
          fontWeight: 600,
        }}
      >
        {user.employeeName?.charAt(0)?.toUpperCase() ?? ''}
      </Avatar>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          sx={{
            fontSize: 17,
            color: ios.label,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {user.employeeName}
        </Typography>
        {detail && (
          <Typography sx={{ fontSize: 13, lineHeight: '18px', color: ios.secondaryLabel, overflowWrap: 'anywhere' }}>
            {detail}
          </Typography>
        )}
      </Box>
      {trailing ?? <KeyboardArrowRightIcon sx={{ fontSize: 22, color: ios.tertiaryLabel, flexShrink: 0 }} />}
    </ListItem>
  );
};

const SortableContactItem = ({ index, user, callRowClick, enableDrag, selected }) => {
  const { attributes, listeners, setNodeRef, style, isDragging } = useSortableRow(user.subUUID, !enableDrag);

  const handleItemClick = () => {
    if (isDragging) return;
    callRowClick(index);
  };

  return (
    <ContactRow
      rowRef={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={handleItemClick}
      style={style}
      user={user}
      selected={selected}
      isDragging={isDragging}
    />
  );
};

const MobileContactList = ({ contacts, callRowClick, callSearch, callAdd, onDragEnd, selectedUUID }) => {
  const { t } = useTranslation();

  return (
    <Box sx={{ width: '100%' }}>
      <Box sx={listSearchSx}>
        <DataSearch callSearch={callSearch} placeholder={t('appHome.searchContacts')} onAdd={callAdd} />
      </Box>
      <Typography sx={appSectionLabelSx}>{t('appHome.contactCount', { count: contacts.length })}</Typography>
      <VerticalSortable
        ids={contacts.map((user) => user.subUUID)}
        keyboard
        onMove={(from, to) => onDragEnd?.(arrayMove(contacts, from, to), to)}
      >
        <List
          disablePadding
          sx={{ mx: '16px', mb: '16px', bgcolor: ios.card, borderRadius: ios.cardRadius, overflow: 'hidden' }}
          onTouchMoveCapture={() => {
            if (isAppHome && document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
          }}
        >
          {contacts.map((user, index) => (
            <SortableContactItem
              key={user.subUUID}
              index={index}
              user={user}
              callRowClick={callRowClick}
              enableDrag={!!onDragEnd}
              selected={user.subUUID === selectedUUID}
            />
          ))}
        </List>
      </VerticalSortable>
    </Box>
  );
};

export default MobileContactList;
