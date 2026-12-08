import { useContext, useState } from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import CheckTable from '@/components/biz/CheckTable';
import { SheetField, SheetPicks, sheetCardSx, useModalBar } from '@/components/Sheet';

// Add a group: a name and what is in it. member: a user group (of members); otherwise a door group (of devices).
// The popup's top bar carries 「登録」. onAdded: called once the group was added.
export default function GroupAdd({ member, onAdded }) {
  const { t } = useTranslation();
  const { gManageDevice, gManageEmployee, gManageGroup, setCustomModalOpen, setModalContent } =
    useContext(GlobalStateContext);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const idOf = (item) => (member ? item.subUUID : item.deviceUUID);
  const ids = picked.map(idOf);
  const rest = (member ? gManageEmployee.employees.Items : gManageDevice.filteredSsmDevices).filter(
    (item) => !ids.includes(idOf(item))
  );
  const pickTitle = t(member ? 'manage.group.selectUsers' : 'contacts.selectDevices');

  useModalBar({
    title: t('manage.group.addNew'),
    confirmLabel: t('contacts.register'),
    canConfirm: Boolean(name) && picked.length > 0,
    busy,
    onConfirm: () => {
      setBusy(true);
      const added = (res) => {
        if (res.success) onAdded(res);
        else setBusy(false);
      };
      if (member) gManageEmployee.addEmployeeGroup({ name, uuids: ids }, added);
      else gManageGroup.addDeviceGroup(name, ids, added);
    },
  });

  const pick = () => {
    setCustomModalOpen(true);
    setModalContent(
      <CheckTable
        title={pickTitle}
        member={member}
        data={rest}
        handleCheck={(value) => {
          setCustomModalOpen(false);
          setPicked((current) => [...current, ...value]);
        }}
      />
    );
  };

  return (
    <>
      <Box sx={sheetCardSx}>
        <SheetField
          autoFocus
          label={t('manage.group.name')}
          placeholder={t('manage.group.name')}
          disabled={busy}
          value={name}
          onChange={setName}
        />
      </Box>
      <SheetPicks
        header={t(member ? 'manage.group.usersCount' : 'manage.group.devicesCount', { num: picked.length })}
        items={picked.map((item) => ({ id: idOf(item), name: member ? item.employeeName : item.deviceName }))}
        onRemove={(id) => setPicked((current) => current.filter((item) => idOf(item) !== id))}
        addLabel={pickTitle}
        canAdd={!busy && rest.length > 0}
        onAdd={pick}
      />
    </>
  );
}
