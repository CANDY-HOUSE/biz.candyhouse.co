import BackButton from '@/components/BackButton';
import React, { useState, useContext, useEffect, useMemo } from 'react';
import { Box, Card } from '@mui/material';
import DataTable from '@/components/biz/device/DataTable';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { DataTableColumns } from '@/components/biz/device/DataTableColumns';
import { useSearchParams } from 'react-router-dom';
import { gUtils } from '@/utils/gUtils';
import CheckTable from '@/components/biz/CheckTable';
import EditableText from '@/components/EditableText';
import { useTranslation } from 'react-i18next';
import { useOperationFailed } from '@/hooks/useFailureToast';

const EmployeeGroupItem = () => {
  const [title, setTitle] = useState('');
  const [items, setItems] = useState([]);
  const [listMember, setListMember] = useState([]);
  const [bindGroups, setBindGroups] = useState([]);
  const [bindGroupsLoaded, setBindGroupsLoaded] = useState(false);
  const { setCustomModalOpen, setModalContent, gManageEmployee, gManageGroup, gStripe, gMediaType } =
    useContext(GlobalStateContext);
  const [searchParams] = useSearchParams();
  const gid = searchParams.get('gid') || '';
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();

  useEffect(() => {
    if (!gStripe.customerInfo.companyID) return;
    if (!gManageEmployee.employeeGroupsLoaded) gManageEmployee.getEmployeeGroups();
    if (!gManageGroup.deviceGroupsLoaded) gManageGroup.getDeviceGroups();
  }, [gStripe.customerInfo.companyID]);

  useEffect(() => {
    // 默认标题
    const deviceItem = gManageEmployee.employeeGroups?.find((item) => item.gid === gid);
    if (!deviceItem) return;
    setTitle(deviceItem?.name || '');
    // 获取设备组绑定的设备
    const users = deviceItem.uuids.map((item) => {
      return gManageEmployee.employees.Items.find((i) => i.subUUID === item);
    });
    setItems(users);
    //可选择的雇员
    setListMember(gManageEmployee.employees.Items.filter((item) => !deviceItem.uuids.includes(item.subUUID)));
  }, [gManageEmployee.employeeGroups, gManageEmployee.employees]);

  const getDeviceGroup = () => {
    gManageEmployee.getDeviceGroup(gid, (res) => {
      setBindGroups(res.data || []);
      setBindGroupsLoaded(true);
    });
  };

  const members = useMemo(
    () =>
      bindGroups.map((uitem) => {
        const findItem = gManageGroup.deviceGroups.Items.find((item) => item.gid === uitem.did);
        let time = t('contacts.alwaysAvailable');
        if (uitem.startTime && uitem.endTime) {
          time = gUtils.getStartTimeEndTime(uitem);
        }
        return {
          memberGName: findItem?.name ?? uitem.did,
          keyLevel: uitem.keyLevel,
          msgdata: time,
          mid: uitem.mid,
          did: uitem.did,
        };
      }),
    [bindGroups, gManageGroup.deviceGroups, t]
  );

  useEffect(() => {
    getDeviceGroup();
  }, [gStripe.customerInfo.companyID]);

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
              gManageEmployee.postEmployeeGroupInfo({ gid, name: newValue }, (res) => {
                callback(res.success);
              });
            }}
          />
        </Box>
      </Card>
      <DataTable
        isShowFooter={false}
        isMobile={gMediaType.isMobile}
        callAdd={() => {
          setCustomModalOpen(true);
          setModalContent(
            <CheckTable
              title={t('manage.group.selectUsers')}
              member
              data={listMember}
              selectableRows={'multiple'}
              handleCheck={(items) => {
                setCustomModalOpen(false);
                const userItem = gManageEmployee.employeeGroups?.find((item) => item.gid === gid);
                gManageEmployee.addEmployeeInGroup(gid, userItem.uuids, items, (res) => {
                  if (res.success) gManageEmployee.getEmployeeGroups();
                  else operationFailed('pages/EmployeeGroupItem.addUser', res.message);
                });
              }}
            />
          );
        }}
        isAdd={true}
        data={items}
        loading={!gManageEmployee.employeeGroupsLoaded}
        isBind={false}
        isBack={false}
        text={t('manage.group.usersCount', { num: items.length })}
        columns={DataTableColumns.groupMember()}
        callDelData={(items) => {
          const userItem = gManageEmployee.employeeGroups?.find((item) => item.gid === gid);
          gManageEmployee.removeEmployeeInGroup(gid, userItem.uuids, items, (res) => {
            if (res.success) gManageEmployee.getEmployeeGroups();
            else operationFailed('pages/EmployeeGroupItem.removeUser', res.message);
          });
        }}
      />
      <DataTable
        isShowFooter={false}
        isMobile={gMediaType.isMobile}
        isAdd={false}
        isDel={false}
        isCsv={false}
        data={members}
        loading={!bindGroupsLoaded || !gManageGroup.deviceGroupsLoaded}
        isBind={false}
        isBack={false}
        text={t('manage.group.groupKey')}
        selectableRows={'none'}
        columns={DataTableColumns.groupMemberKey({
          click: (did) => {
            let result = members.find((item) => item.did === did);
            if (result) {
              const param = {
                mid: result.mid,
                did: result.did,
                keyLevel: result.keyLevel,
              };
              gManageEmployee.removeDeviceGroup(param, (res) => {
                if (res.success) getDeviceGroup();
                else operationFailed('pages/EmployeeGroupItem.removeGroupKey', res.message);
              });
            }
          },
          members,
        })}
      />
    </>
  );
};

export default EmployeeGroupItem;
