import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { gUtils } from '@/utils/gUtils';
import DataTable from '@/components/biz/device/DataTable';
import { DataTableColumns } from '@/components/biz/device/DataTableColumns';
import AddSheet from '@/components/biz/device/AddSheet';
import RoleAdd from '@/components/biz/device/RoleAdd';
import { useTranslation } from 'react-i18next';
import { textMatches } from '@/hooks/useSearch';

const EmployeeRoles = () => {
  const initRole = [{ tag: '', companyID: '', access: ['1', '2'] }];
  const [companyRoles, setCompanyRoles] = useState(initRole);
  const { gManageEmployee, gStripe } = useContext(GlobalStateContext);
  const addSheetRef = useRef(null);
  const { t } = useTranslation();

  const changeSingleAccess = (tagSetting) => {
    delete tagSetting.isShowAdd;
    gManageEmployee.postTag(tagSetting, (res) => {
      if (!res.success) gManageEmployee.getTags();
    });
  };

  useEffect(() => {
    setCompanyRoles(applyRoles);
  }, [gManageEmployee.tags]);

  const applyRoles = useMemo(() => {
    let res = gManageEmployee.tags;
    if (!res.length) {
      return [];
    }
    let result = res.map((item) => {
      item.isShowAdd = true;
      if (item.tag === 'オーナー') {
        item.access = gUtils.allTags;
        item.isShowAdd = false;
      } else if (item.tag === 'ゲスト') {
        item.access = ['権限なし'];
        item.isShowAdd = false;
      } else if (item.tag === 'マネージャー') {
        item.access = gUtils.allTags;
        item.isShowAdd = false;
      }
      return item;
    });
    return result;
  }, [gManageEmployee.tags]);

  useEffect(() => {
    if (!gStripe.customerInfo.companyID) return;
    if (gManageEmployee.tags.length > 0) return;
    gManageEmployee.getTags();
  }, [gStripe.customerInfo.companyID]);

  return (
    <AddSheet ref={addSheetRef} popupComponent={<RoleAdd onAdded={() => addSheetRef.current.handleClose()} />}>
      <DataTable
        wholePage
        data={companyRoles}
        loading={!gManageEmployee.tagsLoaded}
        selectableRows={'none'}
        isCsv={false}
        isBind={false}
        isDel={false}
        rowHeight={'large'}
        columns={DataTableColumns.companyRole({
          companyRoles,
          setCompanyRoles,
          gManageEmployee,
          changeSingleAccess,
        })}
        callAdd={() => {
          addSheetRef.current.handleOpen();
        }}
        /* 这张表的行可以就地编辑，所以自己留着一份；只有比对规则用共用的 */
        callSearch={(text) =>
          setCompanyRoles(applyRoles.filter((item) => textMatches([item.tag, ...item.access], text)))
        }
        searchPlaceholder={t('search.roles')}
      />
    </AddSheet>
  );
};

export default EmployeeRoles;
