import ActionMenu, { ActionMenuItem } from './ActionMenu';
import PageHeader from '@/components/PageHeader';
import { isAppHome } from '@/services/deviceService';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  List,
  ListItem,
  ListItemAvatar,
  ListItemText,
  Avatar,
  IconButton,
  Chip,
  Typography,
  Collapse,
  SvgIcon,
} from '@mui/material';
import { MoreHoriz } from '@mui/icons-material';
import DisclosureChevron from './DisclosureChevron';
import { DataSearch } from '@components/biz/device/DataSearch';
import { emptyNoteSx, groupCardSx } from '@/components/SettingsGroup';
import { DeferredLoading, FailureRetry } from './deferredComponent';
import { useTranslation } from 'react-i18next';
import useSearch from '@/hooks/useSearch';
import { SvgArrow } from '@/assets/svg/svgLock';
import { gUtils } from '@/utils/gUtils';
import { PATHS } from '@/routes/manifest';
import { useSettingsBack, useSettingsNavigate, useSettingsSearchParams } from '@/components/settingsSubPage';
import { appEvent } from '@/services/appNavigation';

const MobileDeviceUsers = ({
  users,
  loaded,
  failed,
  onRetry,
  fetchUserAndDevices,
  onAddClickHandler,
  onRemoveUser,
  onModifyGuestTag,
  onShareGuestQRCode,
  gStrip,
  gManageEmployee,
  defaultManageMode = false,
  hasMore = false,
}) => {
  const { rows: foundUsers, query, setQuery } = useSearch(users, (user) => user.employeeName);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState({});
  const [expandedItems, setExpandedItems] = useState(new Set());
  const { t } = useTranslation();
  const prevUsersCountRef = useRef();
  const settingsNavigate = useSettingsNavigate();
  const back = useSettingsBack();
  const [searchParams] = useSettingsSearchParams();
  const isSettingPush = Boolean(searchParams.get('setting')) === true;
  const isManage = searchParams.get('type') === 'manage';

  const groupedUsers = useMemo(() => {
    const result = [];
    const processed = new Set();
    users.forEach((user) => {
      const key = user.subUUID || user.guestKeyId;
      if (processed.has(key)) return;
      if (user.guestKeyId) {
        const matchingItems = users.filter((item) => item.secretKey === user.guestKeyId && item.subUUID);
        if (matchingItems.length > 0) {
          result.push({
            ...user,
            employeeName: gUtils.formatTimestampToMonthDayLocal(user.employeeName) ?? user.employeeName,
            items: matchingItems,
          });
          matchingItems.forEach((item) => processed.add(item.subUUID));
        } else {
          result.push({
            ...user,
            employeeName: gUtils.formatTimestampToMonthDayLocal(user.employeeName) ?? user.employeeName,
          });
        }
        processed.add(key);
      } else if (user.secretKey) {
        const hasMatchingGuest = users.some((item) => item.guestKeyId === user.secretKey);
        if (!hasMatchingGuest) {
          result.push(user);
          processed.add(key);
        }
      } else {
        result.push(user);
        processed.add(key);
      }
    });
    return result;
  }, [users]);

  const displayList = query ? foundUsers : groupedUsers;

  useEffect(() => {
    if (displayList && displayList.length > 0) {
      const allExpandableItems = displayList
        .filter((user) => user.guestKeyId?.length > 0 && user.items?.length > 0)
        .map((user) => user.guestKeyId);
      setExpandedItems(new Set(allExpandableItems));
    }
  }, [displayList]);

  const toggleExpand = (key) => {
    setExpandedItems((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(key)) {
        newSet.delete(key);
      } else {
        newSet.add(key);
      }
      return newSet;
    });
  };

  useLayoutEffect(() => {
    if (fetchUserAndDevices) {
      fetchUserAndDevices(isManage || defaultManageMode);
    }
  }, []);

  useEffect(() => {
    if (users.length < 1) {
      return;
    }
    const currentUsersCount = users?.length || 0;
    const prevUsersCount = prevUsersCountRef.current;
    if (prevUsersCount !== undefined && currentUsersCount !== prevUsersCount) {
      appEvent('app-refresh');
    }
    prevUsersCountRef.current = currentUsersCount;
  }, [users]);

  const handleOpenPage = () => {
    const url = new URL(window.location.href);
    const newSearchParams = new URLSearchParams(url.searchParams);
    newSearchParams.set('type', 'manage');
    newSearchParams.set('setting', true);
    const did = newSearchParams.get('did');
    did && newSearchParams.set('deviceUUID', did);
    newSearchParams.delete('did');
    settingsNavigate({
      pathname: PATHS.deviceSetting.user,
      search: newSearchParams.toString(),
    });
  };

  useEffect(() => {
    if (!drawerOpen) {
      setSelectedUser({});
    }
  }, [drawerOpen]);

  const me = useMemo(() => {
    return users.find((it) => it.subUUID === gStrip.customerInfo.subUUID);
  }, [users]);

  const handleAddContact = () => {
    const subUUID = selectedUser.subUUID;
    if (!subUUID) return;
    gManageEmployee.addEmployee(
      [
        {
          friendID: subUUID,
          companyID: gStrip.customerInfo.companyID,
        },
      ],
      (resp) => {
        resp.success && appEvent('app-refresh');
      }
    );
    setDrawerOpen(false);
  };

  // 還沒有持有人可畫時放的現成零件，管理清單與頭像列共用：失敗 → 未答 → 答了且空
  const waiting = failed ? (
    <FailureRetry error={failed} onRetry={onRetry} />
  ) : !loaded ? (
    <DeferredLoading />
  ) : (
    <Box sx={emptyNoteSx}>{t(query ? 'bizui.table.noMatch' : 'bizui.table.empty')}</Box>
  );

  if (isManage || defaultManageMode) {
    // As a page of its own the list is one card on the grouped background (search box on the ground above it);
    // as the users tab of the PC detail panel (defaultManageMode) it lies flat on the panel.
    const inset = !defaultManageMode;
    return (
      <Box sx={{ width: '100%' }}>
        {!isAppHome && isSettingPush && <PageHeader onBack={back} />}
        <Box sx={{ p: 2, pb: 1, display: 'flex' }}>
          <DataSearch callSearch={setQuery} placeholder={t('search.users')} onAdd={onAddClickHandler} />
        </Box>
        {displayList.length > 0 ? (
          <List sx={{ pt: 0, ...(inset && { ...groupCardSx, mx: '16px', py: '4px' }) }}>
            {displayList.map((user, _index) => (
              <Box key={user.subUUID || user.guestKeyId}>
                <ListItem
                  sx={{ py: 0 }}
                  onClick={() => {
                    if (parseInt(user.keyLevel) < parseInt(me?.keyLevel) || me?.subUUID === user.subUUID) return;
                    setSelectedUser(user);
                    setDrawerOpen(true);
                  }}
                >
                  <ListItemAvatar>
                    <Avatar variant="circular" sx={{ bgcolor: 'info.light' }}>
                      {user.employeeName?.charAt(0)?.toUpperCase() ?? ''}
                    </Avatar>
                  </ListItemAvatar>
                  <ListItemText
                    primary={
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <span>{user.employeeName}</span>
                        <Chip
                          label={
                            parseInt(user.keyLevel) === 0
                              ? t('deviceMember.role.owner')
                              : parseInt(user.keyLevel) === 1
                                ? t('deviceMember.role.manager')
                                : t('deviceMember.role.guest')
                          }
                          size="small"
                          variant="filled"
                          color="primary.main"
                          sx={{ fontSize: '0.6rem', height: '1.2rem' }}
                        />
                      </Box>
                    }
                    secondary={
                      <>
                        {user.employeeEmail && (
                          <Typography component="span" sx={{ color: 'text.secondary', fontSize: '0.7rem' }}>
                            {user.employeeEmail}
                          </Typography>
                        )}
                        {user.msgdata && (
                          <Typography component="span" sx={{ color: 'text.secondary', fontSize: '0.7rem' }}>
                            {user.msgdata}
                          </Typography>
                        )}
                      </>
                    }
                  />
                  {user.guestKeyId?.length > 0 && (
                    <IconButton
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpand(user.guestKeyId);
                      }}
                      sx={{ mr: 0, color: user.items?.length > 0 ? 'title.main' : 'info.light' }}
                    >
                      <DisclosureChevron open={expandedItems.has(user.guestKeyId)} />
                    </IconButton>
                  )}
                </ListItem>
                {user.items && (
                  <Collapse in={expandedItems.has(user.guestKeyId)} timeout="none">
                    {user.items.map((subUser) => (
                      <ListItem
                        key={subUser.subUUID || subUser.guestKeyId}
                        onClick={() => {
                          if (parseInt(subUser.keyLevel) < parseInt(me.keyLevel) || me.subUUID === subUser.subUUID)
                            return;
                          setSelectedUser(subUser);
                          setDrawerOpen(true);
                        }}
                        sx={{ pl: 4, py: 0 }}
                      >
                        <ListItemAvatar>
                          <Avatar variant="circular" sx={{ bgcolor: 'info.light' }}>
                            {subUser.employeeName?.charAt(0)?.toUpperCase() ?? ''}
                          </Avatar>
                        </ListItemAvatar>
                        <ListItemText
                          primary={
                            <Box sx={{ display: 'flex', alignItems: 'center' }}>
                              <span>{subUser.employeeName}</span>
                            </Box>
                          }
                          secondary={
                            <>
                              {subUser.employeeEmail && (
                                <Typography component="span" sx={{ color: 'text.secondary', fontSize: '0.7rem' }}>
                                  {subUser.employeeEmail}
                                </Typography>
                              )}
                            </>
                          }
                        />
                      </ListItem>
                    ))}
                  </Collapse>
                )}
              </Box>
            ))}
          </List>
        ) : (
          waiting
        )}
        <ActionMenu open={drawerOpen} title={selectedUser.employeeName} onClose={() => setDrawerOpen(false)}>
          {selectedUser.guestKeyId?.length > 0 && (
            <>
              <ActionMenuItem
                onClick={() => {
                  setDrawerOpen(false);
                  onModifyGuestTag(selectedUser);
                }}
              >
                {t('pages.sesameAccessControlDevice.index.ModifyGuestKeyTag')}
              </ActionMenuItem>
              {/* 限时钥匙只发给公司成员，云端也不给它生成二维码 */}
              {!selectedUser.startAt && (
                <ActionMenuItem
                  onClick={() => {
                    setDrawerOpen(false);
                    onShareGuestQRCode(selectedUser);
                  }}
                >
                  {t('pages.sesameAccessControlDevice.index.ShareTheKey')}
                </ActionMenuItem>
              )}
            </>
          )}
          <ActionMenuItem
            danger
            onClick={() => {
              onRemoveUser(selectedUser);
              setDrawerOpen(false);
            }}
          >
            {t('deviceMember.opt.revoke')}
          </ActionMenuItem>
          {selectedUser.subUUID && (
            <ActionMenuItem onClick={handleAddContact}>{t('deviceMember.opt.addContact')}</ActionMenuItem>
          )}
        </ActionMenu>
      </Box>
    );
  }
  // 失敗畫面有自己的「重試」，不放進整列可點的這一列；轉圈與空說明放在同一列裡，雲端答了之後版面不跳
  if (failed && displayList.length < 1) return waiting;
  return (
    <Box
      sx={{
        width: '100%',
        bgcolor: 'background.paper',
        p: 2,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        height: 80,
      }}
      onClick={handleOpenPage}
    >
      {displayList.length < 1 ? (
        <Box sx={{ flex: 1, minWidth: 0 }}>{waiting}</Box>
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1, minWidth: 0, overflow: 'hidden' }}>
          {displayList.map((user) => (
            <Avatar
              key={user.subUUID || user.guestKeyId}
              sx={{
                flex: '1 1 0',
                minWidth: 0,
                maxWidth: 48,
                height: 'auto',
                aspectRatio: '1 / 1',
                background: 'linear-gradient(180deg, #A5ABB8 0%, #858994 100%)',
                fontWeight: 600,
              }}
            >
              {user.employeeName?.charAt(0)?.toUpperCase() ?? ''}
            </Avatar>
          ))}
          {hasMore && (
            <Avatar
              sx={{
                flex: '1 1 0',
                minWidth: 0,
                maxWidth: 48,
                height: 'auto',
                aspectRatio: '1 / 1',
                background: 'linear-gradient(180deg, #A5ABB8 0%, #858994 100%)',
                fontWeight: 600,
              }}
            >
              <MoreHoriz />
            </Avatar>
          )}
        </Box>
      )}
      <SvgIcon component={SvgArrow} />
    </Box>
  );
};

export default MobileDeviceUsers;
