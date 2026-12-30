import React, { useContext, useEffect, useMemo, useRef } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { DataTableColumns } from '@/components/biz/device/DataTableColumns';
import { createSearchParams, useNavigate } from 'react-router-dom';
import DataTable from '@/components/biz/device/DataTable';
import AddSheet from '@/components/biz/device/AddSheet';
import GroupAdd from '@/components/biz/device/GroupAdd';
import { PATHS } from '@/routes/manifest';
import { useTranslation } from 'react-i18next';
import useSearch from '@/hooks/useSearch';
import { useOperationFailed } from '@/hooks/useFailureToast';

const DeviceGroup = () => {
  const { gStripe, gManageDevice, gManageGroup, gManageEmployee, gIot } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const addSheetRef = useRef(null);

  useEffect(() => {
    if (!gStripe.customerInfo.companyID) return;
    if (!gManageEmployee.employeeGroups) {
      gManageEmployee.getEmployeeGroups();
    }
    gManageGroup.getDeviceGroups();
  }, [gStripe.customerInfo.companyID]);

  const applyGroups = useMemo(() => {
    const employeeGroupMap = new Map((gManageEmployee.employeeGroups || []).map((group) => [group.gid, group]));
    const nresult = gManageGroup.deviceGroups.Items.map((deviceGroup) => {
      const members = deviceGroup.employeeGroups.map((gid) => {
        const employeeGroup = employeeGroupMap.get(gid);
        return employeeGroup ? { ...employeeGroup, memberGName: employeeGroup.name } : { memberGName: gid };
      });
      return {
        ...deviceGroup,
        members,
      };
    });
    return nresult;
  }, [gManageGroup.deviceGroups, gManageEmployee.employeeGroups]);
  const { rows: data, setQuery } = useSearch(applyGroups, (item) => [
    item.name,
    ...item.members.map((member) => member.memberGName),
  ]);

  return (
    <AddSheet ref={addSheetRef} popupComponent={<GroupAdd onAdded={() => addSheetRef.current.handleClose()} />}>
      <DataTable
        wholePage
        data={data}
        loading={!gManageGroup.deviceGroupsLoaded}
        isBind={false}
        isBack={false}
        rowHeight={'large'}
        isKey={true}
        exportType="deviceGroups"
        callRowClick={(index) => {
          navigate({
            pathname: PATHS.doors.groupItem,
            search: createSearchParams({ gid: data[index].gid }).toString(),
          });
        }}
        callAdd={() => {
          addSheetRef.current.handleOpen();
        }}
        columns={DataTableColumns.deviceGroup({
          clickCall: (list, cmd) => {
            list.forEach((it) => {
              const device = gManageDevice.filteredSsmDevices.find((item) => item.deviceUUID === it);
              if (device) {
                gIot
                  .sendCommandToWM2({ device_id: it, cmd, sescretKey: device.secretKey })
                  .catch((error) => operationFailed('pages/biz/devices/group/DeviceGroup.clickCall', error));
              }
            });
          },
        })}
        callDelData={(items) => {
          let ids = items.map((item) => ({ gid: item.gid }));
          gManageGroup.removeDeviceGroups(ids);
        }}
        btnCallKey={(choosedItems) => {
          let gids = choosedItems.map((item) => item.gid).join(',');
          if (!gids) return;
          navigate({
            pathname: PATHS.doors.groupShare,
            search: createSearchParams({ gids }).toString(),
          });
        }}
        callSearch={setQuery}
        searchPlaceholder={t('search.groups')}
      />
    </AddSheet>
  );
};

export default DeviceGroup;
