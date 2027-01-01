import { useTranslation } from 'react-i18next';
import BackButton from '@/components/BackButton';
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Box, Typography } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { gUtils } from '@/utils/gUtils';
import EditableText from '@/components/EditableText';
import { DataTableColumns } from '@/components/biz/device/DataTableColumns';
import DataTable from '@/components/biz/device/DataTable';
import DeleteMenuButton from '@/components/biz/DeleteMenuButton';
import CheckTable from '@/components/biz/CheckTable';
import KeyLevelSelector from '@/components/biz/KeyLevelSelector';
import MobileUserDevices from '@/components/MobileUserDevices';
import { isAppHome } from '@/services/deviceService';
import UserBasicInfo from '@/components/biz/device/UserBasicInfo';
import { DetailPanelContext } from '@/components/detailPanelContext';
import SettingsGroup, { settingsPageSx } from '@/components/SettingsGroup';
import { ios } from '@/theme/appHomeStyle';
import { appEvent } from '@/services/appNavigation';
import { usePageBack } from '@/hooks/usePageBack';
import { useCardList } from '@/hooks/useAuthLists';

// UserBasicInfo draws bare label / value rows; in the card they get row padding and iOS text colors.
const infoCardSx = {
  '& .MuiListItem-root': { px: '16px', height: 'auto', minHeight: 52, gap: 2 },
  '& .MuiListItem-root > .MuiTypography-root:first-of-type': {
    flexShrink: 0,
    fontSize: 17,
    fontWeight: 400,
    color: ios.label,
  },
  '& .MuiListItem-root > .MuiTypography-root:last-of-type:not(:first-of-type)': {
    fontSize: 17,
    fontWeight: 400,
    color: ios.secondaryLabel,
    textAlign: 'right',
    // APP 裡整頁文字預設不能選（App.js）；值這一欄放開，長按就能選取、複製
    userSelect: 'text',
  },
};

// 這位成員名下的卡片：有才顯示。顯示這一塊的組織才掛上，卡片清單也才被讀（hooks/useAuthLists）。
const EmployeeCards = ({ uid }) => {
  const { t } = useTranslation();
  const { gManageDevice } = useContext(GlobalStateContext);
  const cardList = useCardList();
  const ref = useRef(null);
  const employeeCards = useMemo(() => {
    const uniqueCards = [];
    const cardIDSet = new Set();
    cardList.nfcCards.forEach((item) => {
      if (!cardIDSet.has(item.cardID)) {
        cardIDSet.add(item.cardID);
        uniqueCards.push(item);
      }
    });
    return uniqueCards.filter((item) => item.subUUID === uid);
  }, [cardList.nfcCards, uid]);
  if (!employeeCards.length) return null;
  return (
    <Box sx={{ mx: '16px' }}>
      <DataTable
        data={employeeCards}
        loading={!cardList.cardsLoaded}
        selectableRows={'none'}
        isBind={false}
        isDel={false}
        text={t('contacts.cardList')}
        columns={DataTableColumns.deviceItemCards({ gManageDevice, ref })}
      />
    </Box>
  );
};

const EmployeeItem = () => {
  const { t } = useTranslation();
  const { gManageEmployee, gStripe, gManageGroup, gManageDevice, setCustomModalOpen, setModalContent } =
    useContext(GlobalStateContext);
  const [rawEmployeeKeys, setRawEmployeeKeys] = useState([]);
  // 鑰匙清單最後收到的回包：還沒答是 null，失敗的留著給畫面顯示原因。清單要對上裝置名稱才畫得出來，裝置也讀到了才算讀完
  const [keysReply, setKeysReply] = useState(null);
  const [searchParams] = useSearchParams();
  const back = usePageBack();
  const panel = useContext(DetailPanelContext);
  const uid = searchParams.get('uid') || '';
  const employeeEmail = searchParams.get('email') || '';
  const [data, setData] = useState({});

  useEffect(() => {
    const user = gManageEmployee.findEmployeeById(uid);
    if (user) {
      setData(user);
    }
  }, [gManageEmployee.employees]);

  const employeeKeys = useMemo(() => {
    const myUUID = gStripe.customerInfo.subUUID;
    if (!myUUID || gManageDevice.companyDevices.length < 1 || rawEmployeeKeys.length < 1) {
      return [];
    }
    const isMe = uid === gStripe.customerInfo.subUUID;
    return rawEmployeeKeys
      .map((item) => {
        if (isMe) {
          return { ...item };
        }
        const matchingDevice = gManageDevice.companyDevices.find((i) => i.deviceUUID === item.deviceUUID);
        if (matchingDevice) {
          return {
            ...item,
            deviceName: matchingDevice.deviceName,
            curLevel: matchingDevice.keyLevel,
          };
        } else {
          return { ...item, deviceName: undefined, msgData: data };
        }
      })
      .filter((item) => {
        return item.deviceName !== undefined;
      });
  }, [gManageDevice.companyDevices, rawEmployeeKeys, gStripe.customerInfo]);

  const fetchEmployeeDeviceKeys = () =>
    gManageGroup.getEmployeeDeviceKeys(uid, (res) => {
      setKeysReply(res);
      if (res.success) {
        let nresult = res.data.map((item) => {
          let data = '';
          if (item.endAt && item.startAt) {
            item.startTime = item.startAt;
            item.endTime = item.endAt;
            data = gUtils.getStartTimeEndTime(item);
          }
          return { ...item, msgData: data };
        });
        setRawEmployeeKeys(nresult);
      }
    });

  useEffect(() => {
    if (isAppHome) {
      gManageDevice.getCompanyDevices();
    }
    return fetchEmployeeDeviceKeys();
  }, [gStripe.customerInfo.companyID]);

  const canSelectedDevices = useMemo(() => {
    if (employeeKeys.length < 1) {
      return gManageDevice.companyDevices.filter((it) => !gUtils.isDeviceKeyGuest(it.keyLevel));
    }
    return gManageDevice.companyDevices.filter((it) => {
      if (gUtils.isDeviceKeyGuest(it.keyLevel)) {
        return false;
      }
      return !employeeKeys.some((exit) => exit?.deviceUUID === it.deviceUUID);
    });
  }, [employeeKeys, gManageDevice.companyDevices]);

  const chooseKeyLevel = (items) => {
    setModalContent(
      <KeyLevelSelector
        showOwnerOption={items[0].keyLevel === 0}
        onConfirm={(keyLevel, cb, validTime) => {
          const allItems = items.flatMap(({ stateInfo: _stateInfo, ...device }) => {
            return {
              ...device,
              rank: 0,
              keyLevel,
              subUUID: uid,
              ...validTime,
            };
          });
          gManageGroup.shareDeviceKeysToEmployees(allItems, (res) => {
            cb && cb();
            if (!res.success) return;
            setCustomModalOpen(false);
            fetchEmployeeDeviceKeys();
          });
        }}
      />
    );
  };

  const onAddButtonClickHandler = () => {
    setCustomModalOpen(true);
    setModalContent(
      <CheckTable
        title={t('contacts.selectDevices')}
        data={canSelectedDevices}
        selectableRows={'single'}
        handleCheck={chooseKeyLevel}
      />
    );
  };

  const displayName = data.employeeName || data.employeeEmail || employeeEmail;

  return (
    <Box sx={settingsPageSx}>
      {/* Contacts read the same in the APP and the browser; a company's member page keeps its title row. */}
      {isAppHome || gStripe.customerInfo.isSesameApp ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', px: '16px', pt: '8px', pb: '24px' }}>
          {!isAppHome && !panel && <BackButton sx={{ alignSelf: 'flex-start', p: 0 }} size="small" onClick={back} />}
          <Avatar
            sx={{
              width: 84,
              height: 84,
              fontSize: 34,
              fontWeight: 600,
              color: '#fff',
              background: 'linear-gradient(180deg, #A5ABB8 0%, #858994 100%)',
            }}
          >
            {displayName?.charAt(0).toUpperCase()}
          </Avatar>
          <Typography
            sx={{
              mt: '12px',
              fontSize: 22,
              fontWeight: 700,
              color: ios.label,
              textAlign: 'center',
              wordBreak: 'break-all',
              userSelect: 'text',
            }}
          >
            {data.employeeName}
          </Typography>
        </Box>
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'center', px: '20px', pb: '16px' }}>
          {!panel && <BackButton sx={{ p: 0 }} size="small" onClick={back}></BackButton>}
          <EditableText
            style={{
              fontSize: '22px',
              fontWeight: 700,
              lineHeight: '1.3',
            }}
            initialValue={data.employeeName}
            onSave={null}
          />
          {uid !== gStripe.customerInfo.subUUID && !gStripe.customerInfo.isSesameApp && (
            <DeleteMenuButton
              onDelete={() => {
                const user = gManageEmployee.findEmployeeById(uid);
                gManageEmployee.removeEmployees([user], (res) => {
                  if (res.success) {
                    if (panel) panel.onRemoved(uid);
                    else back();
                  }
                });
              }}
            />
          )}
        </Box>
      )}
      <SettingsGroup cardSx={infoCardSx}>
        <UserBasicInfo
          data={data}
          employeeEmail={employeeEmail}
          isSesameApp={gStripe.customerInfo.isSesameApp}
          onSave={(params, callback) => {
            gManageEmployee.postEmployeeInfo(params, (res) => {
              callback(res.success);
            });
          }}
        />
      </SettingsGroup>
      <MobileUserDevices
        onAddButtonClickHandler={onAddButtonClickHandler}
        deviceKeys={employeeKeys}
        loaded={!!keysReply && gManageDevice.devicesLoaded}
        failed={keysReply?.success === false && keysReply}
        onRetry={() => {
          setKeysReply(null);
          fetchEmployeeDeviceKeys();
        }}
        onRemoveUser={
          gStripe.customerInfo.isSesameApp
            ? (cb) => {
                gManageEmployee.removeEmployees(
                  [
                    {
                      subUUID: uid,
                      companyID: gStripe.customerInfo.companyID,
                    },
                  ],
                  (res) => {
                    cb && cb();
                    if (res.success) {
                      appEvent('app-refresh');
                      if (panel) panel.onRemoved(uid);
                      else back();
                    }
                  }
                );
              }
            : null
        }
        onDelete={(deviceUUID) => {
          const deviceItem = employeeKeys.find((it) => it.deviceUUID === deviceUUID);
          const data = {
            subUUID: deviceItem.subUUID,
            deviceUUID: deviceItem.deviceUUID,
          };
          gManageGroup.removeEmployeeDeviceKey(data, (res) => {
            res.success && fetchEmployeeDeviceKeys();
          });
        }}
      />
      {!gStripe.customerInfo.isSesameApp && <EmployeeCards uid={uid} />}
    </Box>
  );
};

export default EmployeeItem;
