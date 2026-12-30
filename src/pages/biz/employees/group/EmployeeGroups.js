import React, { useContext, useEffect, useMemo, useRef } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import DataTable from '@/components/biz/device/DataTable';
import { DataTableColumns } from '@/components/biz/device/DataTableColumns';
import { createSearchParams, useNavigate } from 'react-router-dom';
import AddSheet from '@/components/biz/device/AddSheet';
import GroupAdd from '@/components/biz/device/GroupAdd';
import { PATHS } from '@/routes/manifest';
import { useTranslation } from 'react-i18next';
import useSearch from '@/hooks/useSearch';

const EmployeeGroups = () => {
  const { gStripe, gManageEmployee, gManageGroup } = useContext(GlobalStateContext);
  const { t } = useTranslation();
  const addSheetRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!gStripe.customerInfo.companyID) return;
    gManageEmployee.getEmployeeGroups();
    gManageGroup.getDeviceGroups();
  }, [gStripe.customerInfo.companyID]);

  const applyGroups = useMemo(() => {
    const deviceGroupMap = new Map((gManageGroup.deviceGroups.Items || []).map((group) => [group.gid, group]));
    const nresult =
      gManageEmployee.employeeGroups?.map((employeeGroup) => {
        const members = (employeeGroup.deviceGroups || []).map((gid) => {
          const deviceGroup = deviceGroupMap.get(gid);
          return deviceGroup ? { ...deviceGroup, memberGName: deviceGroup.name } : { memberGName: gid };
        });
        return {
          ...employeeGroup,
          members,
        };
      }) || [];
    return nresult;
  }, [gManageGroup.deviceGroups, gManageEmployee.employeeGroups]);
  const { rows: tbData, setQuery } = useSearch(applyGroups, (item) => [
    item.name,
    ...item.members.map((member) => member.memberGName),
  ]);

  return (
    <AddSheet ref={addSheetRef} popupComponent={<GroupAdd member onAdded={() => addSheetRef.current.handleClose()} />}>
      <DataTable
        wholePage
        data={tbData}
        loading={!gManageEmployee.employeeGroupsLoaded}
        path={''}
        isBind={false}
        isBack={false}
        rowHeight={'large'}
        columns={DataTableColumns.membersGroup()}
        exportType="memberGroups"
        callRowClick={(index) => {
          navigate({
            pathname: PATHS.members.groupItem,
            search: createSearchParams({ gid: tbData[index].gid }).toString(),
          });
        }}
        callAdd={() => {
          addSheetRef.current.handleOpen();
        }}
        callDelData={(items) => {
          const gids = items.map((item) => item.gid);
          gManageEmployee.removeEmployeeGroups(gids);
        }}
        callSearch={setQuery}
        searchPlaceholder={t('search.groups')}
      />
    </AddSheet>
  );
};

export default EmployeeGroups;
