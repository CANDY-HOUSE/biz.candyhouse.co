import { useContext, useState } from 'react';
import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { SheetField, SheetNote, sheetCardSx, useModalBar } from '@/components/Sheet';
import { groupLabelSx } from '@/components/SettingsGroup';
import { gUtils } from '@/utils/gUtils';
import CSVHandler from './CSVHandler';
import CheckMember from './CheckMember';
import RolePicker from './RolePicker';

const blank = { employeeName: '', employeeEmail: '', department: '', phone: '' };

// Add a user to the company: one by the form (name, email and at least one role), or many from a file.
// The popup's top bar carries 「登録」. completionCallback: called with the reply once users were added.
export default function AddEmployee({ tags, completionCallback }) {
  const { t } = useTranslation();
  const { gStripe, gManageEmployee, setModalContent, setCustomModalOpen, setSnackbarValue, gMediaType } =
    useContext(GlobalStateContext);
  const [member, setMember] = useState(blank);
  const [roles, setRoles] = useState([]);
  const [busy, setBusy] = useState(false);
  const { companyID } = gStripe.customerInfo;
  const ownerEmail = (gStripe.customerInfo.mainEmail || gStripe.customerInfo.employeeEmail)?.toLowerCase();
  const isOwner = (mail) => Boolean(ownerEmail) && mail?.toLowerCase() === ownerEmail;
  const valid = (item) => gUtils.isValidEmail(item.employeeEmail) && Boolean(item.employeeName?.trim());
  const field = (key, name) => ({
    label: name,
    placeholder: name,
    disabled: busy,
    value: member[key],
    onChange: (value) => setMember({ ...member, [key]: value }),
    onEnter: () => add(),
  });

  const submit = (items, done) => {
    setBusy(true);
    gManageEmployee.addEmployee(items, (res) => {
      setBusy(false);
      setMember(blank);
      setRoles([]);
      done?.();
      completionCallback?.(res);
    });
  };

  // The owner cannot be added again; the note under the fields says so.
  const canAdd = valid(member) && roles.length > 0 && !isOwner(member.employeeEmail);
  const add = () =>
    canAdd &&
    !busy &&
    submit([
      {
        ...member,
        department: member.department.trim() || undefined,
        phone: member.phone.trim() || undefined,
        tag: roles,
        companyID,
      },
    ]);

  useModalBar({
    title: t('bizui.checkMember.addUsers'),
    confirmLabel: t('contacts.register'),
    canConfirm: canAdd,
    busy,
    onConfirm: add,
  });

  // Users from a file all get the role picked in the next step; the owner's row keeps the owner's role.
  const addFromFile = (fileData, tag, done) => {
    const failed = (msg) => {
      setSnackbarValue({ open: true, msg });
      done();
      setCustomModalOpen(false);
    };
    const items = gUtils.csvUtils
      .normalizeCsvRows(fileData, gUtils.csvUtils.importFields.members)
      .filter((row) => row.email && row.email !== 'undefined' && row.userName && row.userName !== 'undefined')
      .map((row) => ({
        companyID,
        employeeEmail: row.email,
        employeeName: row.userName,
        tag: isOwner(row.email) ? gStripe.customerInfo.tag : tag,
        phone: row.phone || '',
        department: row.department || '',
      }));
    if (!items.every(valid)) return failed(t('contacts.invalidProfile'));
    const mails = items.map((item) => item.employeeEmail.toLowerCase());
    const repeated = [...new Set(mails.filter((mail, index) => mails.indexOf(mail) !== index))];
    if (repeated.length) return failed(`${t('contacts.duplicateEmails')}\n${repeated.join('\n')}`);
    submit(items, () => {
      setCustomModalOpen(false);
      done();
    });
  };
  const pickFileRole = (fileData) => {
    setModalContent(<CheckMember tags={tags} btnSure={(tag, done) => addFromFile(fileData, tag, done)} />);
    setCustomModalOpen(true);
  };

  return (
    <>
      <Box>
        <Box sx={sheetCardSx}>
          <SheetField autoFocus {...field('employeeName', t('contacts.userName'))} />
          <SheetField
            type="email"
            inputProps={{ inputMode: 'email', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false }}
            {...field('employeeEmail', t('contacts.email'))}
          />
          <SheetField {...field('department', t('contacts.optionalDepartment'))} />
          <SheetField type="tel" {...field('phone', t('contacts.optionalPhone'))} />
        </Box>
        <SheetNote>{isOwner(member.employeeEmail) && t('contacts.ownerEmailError')}</SheetNote>
      </Box>
      <Box>
        <Typography sx={{ ...groupLabelSx, pb: '6px' }}>{t('contacts.role')}</Typography>
        <RolePicker tags={tags} value={roles} onChange={setRoles} disabled={busy} />
      </Box>
      {!gMediaType.isMobile && (
        <Box sx={{ display: 'flex', justifyContent: 'center' }}>
          <CSVHandler setData={pickFileRole} loading={busy} />
        </Box>
      )}
    </>
  );
}
