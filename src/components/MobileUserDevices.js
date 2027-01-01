import ActionMenu, { ActionMenuItem } from './ActionMenu';
import React, { useState } from 'react';
import { Box, Typography, List, ListItem, ListItemText, Divider } from '@mui/material';
import DeleteItem from '@/components/biz/DeleteItem';
import { useTranslation } from 'react-i18next';
import { ios } from '@/theme/appHomeStyle';
import { SheetAction } from './Sheet';
import SettingsGroup from './SettingsGroup';
import { Reading } from './deferredComponent';

const MobileUserDevices = ({
  deviceKeys,
  loaded,
  failed,
  onRetry,
  onAddButtonClickHandler,
  onDelete,
  onRemoveUser,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [removeLoading, setRemoveLoading] = useState(false);
  const { t } = useTranslation();

  const roleAndTime = (device) => {
    const role =
      parseInt(device.keyLevel) === 0
        ? t('deviceMember.role.owner')
        : parseInt(device.keyLevel) === 1
          ? t('deviceMember.role.manager')
          : t('deviceMember.role.guest');
    return `${role}`;
  };

  return (
    <>
      <Box>
        <SettingsGroup header={t('pages.sesameAccessControlDevice.index.UserKeyList')}>
          <List disablePadding>
            <Reading
              failed={failed}
              loaded={loaded}
              onRetry={onRetry}
              empty={
                <>
                  <Typography sx={{ px: '16px', py: '15px', fontSize: 15, color: ios.secondaryLabel }}>
                    {t('pages.sesameAccessControlDevice.index.NoResult')}
                  </Typography>
                  <Divider light />
                </>
              }
            >
              {deviceKeys.length > 0 &&
                deviceKeys.map((device, index) => (
                  <React.Fragment key={index}>
                    <ListItem
                      disablePadding
                      sx={{
                        minHeight: 60,
                        pl: '16px',
                        '& .MuiListItemSecondaryAction-root': {
                          right: '8px',
                        },
                      }}
                      secondaryAction={
                        <DeleteItem
                          handleCheck={(_e) => {
                            onDelete && onDelete(device.deviceUUID);
                          }}
                          employeeRole={parseInt(device.keyLevel) < parseInt(device.curLevel) ? 'Owner' : ''}
                        />
                      }
                    >
                      <ListItemText
                        primary={
                          <Typography
                            sx={{
                              fontSize: 17,
                              color: ios.label,
                              mb: '2px',
                              mr: 5,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              maxWidth: '100%',
                            }}
                          >
                            {device.deviceName}
                          </Typography>
                        }
                        secondary={
                          <>
                            <Typography component="span" sx={{ color: ios.secondaryLabel, fontSize: 13 }}>
                              {roleAndTime(device)}
                            </Typography>
                            <Typography component="span" sx={{ color: ios.secondaryLabel, ml: 1, fontSize: 13 }}>
                              {device.msgData || t('contacts.alwaysAvailable')}
                            </Typography>
                          </>
                        }
                      />
                    </ListItem>
                    <Divider light />
                  </React.Fragment>
                ))}
            </Reading>
          </List>
          <SheetAction onClick={onAddButtonClickHandler}>{t('manage.share.issueKey')}</SheetAction>
        </SettingsGroup>
        {onRemoveUser && (
          <SettingsGroup>
            <SheetAction danger onClick={() => setDrawerOpen(true)}>
              {t('pages.sesameAccessControlDevice.index.DeleteFrienddHint')}
            </SheetAction>
          </SettingsGroup>
        )}
        <ActionMenu open={drawerOpen} onClose={() => setDrawerOpen(false)}>
          <ActionMenuItem
            danger
            busy={removeLoading}
            onClick={() => {
              setRemoveLoading(true);
              onRemoveUser &&
                onRemoveUser(() => {
                  setRemoveLoading(false);
                  setDrawerOpen(false);
                });
            }}
          >
            {t('pages.ir.remote.delete')}
          </ActionMenuItem>
        </ActionMenu>
      </Box>
    </>
  );
};

export default MobileUserDevices;
