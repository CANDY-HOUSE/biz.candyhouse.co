import BackButton from '@/components/BackButton';
import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Card, Box } from '@mui/material';
import DataTable from '@/components/biz/device/DataTable';
import CheckTable from '@/components/biz/CheckTable';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { DataTableColumns } from '@/components/biz/device/DataTableColumns';
import { useSearchParams } from 'react-router-dom';
import { gUtils } from '@/utils/gUtils';
import EditableText from '@/components/EditableText';
import { useTranslation } from 'react-i18next';
import { useOperationFailed } from '@/hooks/useFailureToast';

const DeviceGroupItem = () => {
  const {
    gStripe,
    gManageGroup,
    gManageEmployee,
    setCustomModalOpen,
    setModalContent,
    gIot,
    gManageDevice,
    gMediaType,
  } = useContext(GlobalStateContext);
  const [title, setTitle] = useState('');
  const [items, setItems] = useState([]);
  const [ssmItems, setSsmItems] = useState([]);
  const [bindGroups, setBindGroups] = useState([]);
  const [bindGroupsLoaded, setBindGroupsLoaded] = useState(false);
  const [searchParams] = useSearchParams();
  const gid = searchParams.get('gid') || '';
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();

  const fetchEmployeeGroups = () => {
    gManageGroup.getEmployeeGroup(gid, (res) => {
      setBindGroups(res.data || []);
      setBindGroupsLoaded(true);
    });
  };

  const members = useMemo(
    () =>
      bindGroups.map((uitem) => {
        const findItem = gManageEmployee.employeeGroups?.find((item) => item.gid === uitem.mid);
        let time = t('contacts.alwaysAvailable');
        if (uitem.startTime && uitem.endTime) {
          time = gUtils.getStartTimeEndTime(uitem);
        }
        return {
          memberGName: findItem?.name ?? uitem.mid,
          keyLevel: uitem.keyLevel,
          msgdata: time,
          mid: uitem.mid,
        };
      }),
    [bindGroups, gManageEmployee.employeeGroups, t]
  );

  useEffect(() => {
    fetchEmployeeGroups();
  }, []);

  useEffect(() => {
    if (!gStripe.customerInfo.companyID) return;
    if (!gManageEmployee.employeeGroupsLoaded) gManageEmployee.getEmployeeGroups();
    if (!gManageGroup.deviceGroupsLoaded) gManageGroup.getDeviceGroups();
  }, [gStripe.customerInfo.companyID]);

  useEffect(() => {
    const deviceItem = gManageGroup.deviceGroups.Items.find((item) => item.gid === gid);
    deviceItem &&
      setSsmItems(
        gManageDevice.filteredSsmDevices.filter((item) => !deviceItem.uuids.some((i) => i === item.deviceUUID))
      );
  }, [gManageGroup.deviceGroups, gManageDevice.filteredSsmDevices]);

  useEffect(() => {
    // 默认标题
    const deviceItem = gManageGroup.deviceGroups.Items.find((item) => item.gid === gid);
    if (!deviceItem) return;
    setTitle(deviceItem?.name || '');
    // 获取设备组绑定的设备
    const devices = gManageDevice.filteredSsmDevices.filter((item) => deviceItem.uuids.includes(item.deviceUUID));
    setItems(devices);
  }, [gManageGroup.deviceGroups, gManageDevice.filteredSsmDevices]);

  const btnAddDevice = () => {
    setCustomModalOpen(true);
    setModalContent(
      <CheckTable
        title={t('contacts.selectDevices')}
        data={ssmItems}
        selectableRows={'multiple'}
        handleCheck={(items) => {
          setCustomModalOpen(false);
          console.log('设备', items);
          const deviceItem = gManageGroup.deviceGroups.Items.find((item) => item.gid === gid);
          gManageGroup.addDeviceInGroup(gid, deviceItem.uuids, items, (res) => {
            gManageGroup.getDeviceGroups();
            if (!res.success) operationFailed('pages/DeviceGroupItem.addDevice', res.message);
          });
        }}
        isWifi={false}
      />
    );
  };

  return (
    <>
      <Card sx={{ padding: '10px', pb: '0' }}>
        <Box sx={{ display: 'flex', alignItems: 'center' }}>
          <BackButton size="small" onClick={() => window.history.back()}></BackButton>
          <EditableText
            style={{
              fontSize: '1.2em',
              fontWeight: 'bold',
              lineHeight: '1.3',
            }}
            initialValue={title}
            onSave={(newValue, callback) => {
              if (!newValue || !callback) {
                return;
              }
              gManageGroup.postDeviceGroupInfo({ gid, name: newValue }, (res) => {
                callback(res.success);
              });
            }}
          />
        </Box>
      </Card>
      <DataTable
        isMobile={gMediaType.isMobile}
        isShowFooter={false}
        callAdd={btnAddDevice}
        isAdd={true}
        data={items}
        loading={!gManageGroup.deviceGroupsLoaded}
        isBind={false}
        isBack={false}
        text={t('manage.group.devicesCount', { num: items.length })}
        columns={DataTableColumns.ssmDevices({ datas: items, gIot: gIot })}
        callDelData={(items) => {
          const deviceItem = gManageGroup.deviceGroups.Items.find((item) => item.gid === gid);
          gManageGroup.removeDeviceInGroup(gid, deviceItem.uuids, items, (res) => {
            gManageGroup.getDeviceGroups();
            console.log('删除设备', res);
            if (!res.success) operationFailed('pages/DeviceGroupItem.removeDevice', res.message);
          });
        }}
      />
      <DataTable
        isMobile={gMediaType.isMobile}
        isShowFooter={false}
        isAdd={false}
        isDel={false}
        isCsv={false}
        data={members}
        loading={!bindGroupsLoaded || !gManageEmployee.employeeGroupsLoaded}
        isBind={false}
        isBack={false}
        text={t('manage.group.groupKey')}
        selectableRows={'none'}
        columns={DataTableColumns.groupDeviceKey({
          click: (mid) => {
            let result = members.find((item) => item.mid === mid);
            if (result) {
              const data = { ...result, did: searchParams.get('gid') };
              delete data.memberGName;
              delete data.msgdata;
              gManageGroup.removeEmployeeGroup(data, (res) => {
                fetchEmployeeGroups();
                if (!res.success) operationFailed('pages/DeviceGroupItem.removeGroupKey', res.message);
              });
            }
          },
        })}
      />
    </>
  );
};

export default DeviceGroupItem;
