import PageHeader from '@/components/PageHeader';
import { syncCredentials } from '@/services/credentialSync';
import { useContext, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemText,
  TextField,
  Typography,
} from '@mui/material';
import { Add, Close, Fingerprint, CreditCard, Dialpad, Face, BackHand } from '@mui/icons-material';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { deviceService, isAppHome } from '@/services/deviceService';
import { appOperation } from '@/services/appOperations';
import {
  credentialItem,
  credentialDisplayId,
  credentialLabels,
  credentialPrefix,
  credentialImport,
  credentialValueHex,
  manualCredentialKinds,
  manualCredentialMaxLength,
  peripheralCapabilities,
} from '@/services/peripheralSettings';
import usePeripheralSettings from '@/hooks/usePeripheralSettings';
import { useAppOnlyNotice, useCloudReadable } from '@/hooks/useBleSnapshot';
import { loadCredentials } from '@/services/bleSnapshot';
import BleStatusBar from './BleStatusBar';
import { ios, illustrationSx } from '@/theme/appHomeStyle';
import SettingsGroup, { groupedRowsSx, settingsHeaderSx } from './SettingsGroup';
import OtpPanel, { supportsOtp } from './biz/device/OtpPanel';
import fingerImage from '@/assets/peripheral/gif_finger.gif';
import faceImage from '@/assets/peripheral/face_tips.png';
import faceProImage from '@/assets/peripheral/facepro_tips.png';
import palmImage from '@/assets/peripheral/palm_tips.png';
import palmProImage from '@/assets/peripheral/palmpro_tips.png';
import nfcCardIcon from '@/assets/peripheral/nfc_card.png';

export default function AppCredentials() {
  const [params] = useSearchParams();
  return (
    <Credentials
      deviceUUID={params.get('deviceUUID') || ''}
      kind={params.get('kind') || ''}
      deviceModel={params.get('deviceModel')}
    />
  );
}
export function Credentials({ deviceUUID: id, kind, deviceModel, onBack, embedded = false }) {
  const { t } = useTranslation();
  const { gManageDevice, gStripe, setSnackbarValue } = useContext(GlobalStateContext);
  const navigate = useNavigate();
  const account = gStripe.customerInfo.subUUID;
  const device = gManageDevice.companyDevices.find((d) => d.deviceUUID?.toUpperCase() === id.toUpperCase());
  const model = device?.deviceModel || deviceModel;
  const supported = peripheralCapabilities(model).includes(kind);
  const { native, request, ready, session } = usePeripheralSettings(id);
  const current = native?.peripheral?.credentials;
  const data = current?.session === session && current.kind === kind ? current : null;
  const [cloudItems, setCloudItems] = useState(null);
  const [reload, setReload] = useState(0);
  const offline = isAppHome && !native?.bleConnected;
  // While disconnected the APP shows the list last synced to the cloud, read-only.
  const cloudList = useCloudReadable(id) && (!isAppHome || offline);
  const items = (!isAppHome ? cloudItems : offline ? (data?.items ?? cloudItems) : data?.items) || [];
  const appOnly = useAppOnlyNotice();
  const [names, setNames] = useState({});
  const [selected, setSelected] = useState(null);
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const alive = useRef(false);
  const queue = useRef(Promise.resolve());
  const revision = useRef(-1);
  const generation = useRef(0);
  const lastSynced = useRef(null);
  const manualKind = isAppHome && manualCredentialKinds.includes(kind);
  const [manual, setManual] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualValue, setManualValue] = useState('');
  const [manualErrors, setManualErrors] = useState({});
  const importFile = useRef(null);
  const importRevision = useRef(null);
  const pressTimer = useRef(null);
  const longPressed = useRef(false);
  const notify = (msg) => setSnackbarValue({ open: true, msg, severity: 'warning' });
  useEffect(() => {
    if (data?.loadFailed || data?.failureRevision > 0) setError(true);
  }, [data?.failureRevision, data?.loadFailed]);
  const limit = kind === 'card' ? 1000 : 100;
  const enqueue = (task) => {
    const next = queue.current.catch(() => {}).then(task);
    queue.current = next;
    return next;
  };
  useEffect(() => {
    alive.current = true;
    revision.current = -1;
    setNames({});
    return () => {
      alive.current = false;
      generation.current++;
    };
  }, [session, kind]);
  useEffect(() => {
    if (!cloudList || !supported) return;
    let active = true;
    setCloudItems(null);
    loadCredentials(id, kind)
      .then((list) => {
        if (!active) return;
        setNames(
          Object.fromEntries(
            list.filter((item) => item.name).map((item) => [item.credentialId.toUpperCase(), item.name])
          )
        );
        setCloudItems(list);
      })
      .catch(() => {
        if (active && !isAppHome) setError(true);
      });
    return () => {
      active = false;
    };
  }, [id, kind, supported, reload, cloudList]);
  useEffect(() => {
    if (!isAppHome || !ready || !native?.bleConnected || !supported) return;
    let active = true;
    const attempt = ++generation.current;
    lastSynced.current = null;
    revision.current = -1;
    setError(false);
    request('credentials', { kind }).catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
      if (generation.current === attempt) generation.current++;
      deviceService.notify('peripheralSettings', { deviceUUID: id, operation: 'credentialsClose', session });
    };
  }, [ready, native?.bleConnected, session, supported, kind]);
  useEffect(() => {
    if (
      !data ||
      data.loading !== false ||
      data.loadFailed ||
      (!data.complete && data.revision === 0) ||
      data.revision === revision.current ||
      !native?.bleConnected ||
      // Each imported entry changes the list; sync once on the full list read after the import.
      data.importing
    ) {
      return;
    }
    revision.current = data.revision;
    const expected = generation.current;
    const list = data.items.map(credentialItem);
    setSyncing(true);
    enqueue(async () => {
      if (!alive.current || expected !== generation.current) return;
      const aliases = await syncCredentials({
        deviceUUID: id,
        account,
        kind,
        // ACK-only empty reads are not full lists. Newly enrolled items can still sync incrementally.
        previous: lastSynced.current ?? (data.complete ? null : []),
        items: list,
        isCurrent: () => alive.current && expected === generation.current,
      });
      if (alive.current && expected === generation.current) {
        lastSynced.current = list;
        setNames((old) => ({ ...old, ...aliases }));
      }
    })
      .catch(() => {
        if (alive.current && expected === generation.current) {
          lastSynced.current = null;
          setError(true);
        }
      })
      .finally(() => {
        if (alive.current) setSyncing(false);
      });
  }, [data?.complete, data?.loading, data?.loadFailed, data?.revision, data?.importing, native?.bleConnected]);
  useEffect(() => {
    if (!data || data.importing) return;
    // A reopened list restarts the device counter at 0; only an increase is a finished import.
    if (importRevision.current === null || data.importRevision <= importRevision.current) {
      importRevision.current = data.importRevision;
      return;
    }
    importRevision.current = data.importRevision;
    if (data.importError) {
      notify(t('peripheral.importFailed', { message: data.importError }));
      return;
    }
    // Same as the retry action: read the whole list again after a JSON import.
    revision.current = -1;
    request('credentials', { kind }).catch(() => setError(true));
  }, [data?.importRevision, data?.importing]);
  const label = (item) =>
    names[item.credentialId.toUpperCase()] || credentialItem(item).name || t(`peripheral.default_${kind}`);
  const act = async (task) => {
    if (busy || !native?.bleConnected) return;
    setBusy(true);
    setError(false);
    try {
      await task();
    } catch (_) {
      if (alive.current) setError(true);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const rename = () =>
    act(async () => {
      const item = credentialItem(selected);
      const nameUUID = item.nameUUID || crypto.randomUUID();
      // Legacy plain-text names must first be replaced with a UUID on the physical device.
      if (!item.nameUUID) await request('credentialRename', { id: item.credentialId, nameUUID });
      const fields = {
        card: ['cardNameUUID', 'cardID'],
        fingerprint: ['fingerPrintNameUUID', 'fingerPrintID'],
        passcode: ['keyBoardPassCodeNameUUID', 'keyBoardPassCode'],
        face: ['faceNameUUID', 'faceID'],
        palm: ['palmNameUUID', 'palmID'],
      };
      const [nameKey, idKey] = fields[kind];
      await enqueue(() =>
        appOperation(
          'biometrics',
          {
            op: `${credentialPrefix(kind)}_putname`,
            [nameKey]: nameUUID,
            [idKey]: item.credentialId,
            name,
            ...(kind === 'card' ? { cardType: item.type } : { type: item.type }),
          },
          { deviceUUID: id, account }
        )
      );
      if (alive.current) {
        setNames((old) => ({ ...old, [item.credentialId.toUpperCase()]: name }));
        setEdit(false);
        setSelected(null);
      }
    });
  const remove = () =>
    act(async () => {
      await request('credentialDelete', { id: selected.credentialId });
      // Cloud sync follows the confirmed BLE list revision, including face/palm delete notifications.
      if (alive.current) setSelected(null);
    });
  // Long press on ⊕ (outside enrolment) opens manual entry, as in the former card and passcode pages.
  const longPress = manualKind
    ? {
        onPointerDown: () => {
          longPressed.current = false;
          clearTimeout(pressTimer.current);
          if (data?.mode === 1) return;
          pressTimer.current = setTimeout(() => {
            longPressed.current = true;
            setManualName('');
            setManualValue('');
            setManualErrors({});
            setManual(true);
          }, 500);
        },
        onPointerUp: () => clearTimeout(pressTimer.current),
        onPointerLeave: () => clearTimeout(pressTimer.current),
        onPointerCancel: () => clearTimeout(pressTimer.current),
        onContextMenu: (event) => event.preventDefault(),
      }
    : {};
  useEffect(() => () => clearTimeout(pressTimer.current), []);
  useEffect(() => {
    if (!offline) return;
    setSelected(null);
    setEdit(false);
    setManual(false);
  }, [offline]);
  const confirmManual = () => {
    const errors = {
      name: manualName.trim() ? '' : t('peripheral.manualNameHint'),
      value: manualValue.trim()
        ? kind === 'card' && manualValue.trim().length % 2
          ? t('peripheral.manualCardIdHint')
          : ''
        : t(kind === 'card' ? 'peripheral.manualCardIdRequired' : 'peripheral.manualPasswordRequired'),
    };
    setManualErrors(errors);
    if (errors.name || errors.value) return;
    const value = credentialValueHex(kind, manualValue.trim());
    const nameValue = manualName.trim();
    setManual(false);
    act(() => request('credentialAdd', { value, name: nameValue }));
  };
  const startImport = () => {
    setManual(false);
    importFile.current?.click();
  };
  const readImport = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json')) {
      notify(t('peripheral.importSelectJson'));
      return;
    }
    let payload;
    try {
      payload = credentialImport(kind, await file.text());
    } catch (readError) {
      notify(t('peripheral.importReadFailed', { message: readError.message }));
      return;
    }
    // A batch import replaces the device list (seen on Touch 2 Pro), so only the file must fit 1000 cards / 100 passcodes.
    if (payload.count > limit) {
      notify(t('peripheral.importOverLimit', { incoming: payload.count, limit }));
      return;
    }
    if (!native?.bleConnected) return;
    request('credentialImport', { data: payload.data }).catch((importError) =>
      notify(t('peripheral.importFailed', { message: importError.message }))
    );
  };
  const ItemIcon = { card: CreditCard, fingerprint: Fingerprint, passcode: Dialpad, face: Face, palm: BackHand }[kind];
  const plainFace = ['sesame_face', 'sesame_face_2'].includes(model);
  const illustration =
    kind === 'fingerprint'
      ? fingerImage
      : kind === 'face'
        ? plainFace
          ? faceImage
          : faceProImage
        : kind === 'palm'
          ? plainFace
            ? palmImage
            : palmProImage
          : null;
  if (!supported) return <Alert severity="warning">{t('peripheral.unsupported')}</Alert>;
  return (
    <Box sx={{ height: embedded ? '100%' : '100vh', overflow: 'auto', bgcolor: ios.background, pb: '32px' }}>
      <PageHeader
        sx={{ ...settingsHeaderSx, ...(embedded && { pl: 0, pr: 2 }) }}
        onBack={onBack ?? (() => navigate(-1))}
        centerTitle={
          <Typography>
            {items.length}/{limit}
          </Typography>
        }
        action={
          <>
            {(busy ||
              syncing ||
              (!isAppHome && cloudItems === null && !error) ||
              (isAppHome && native?.bleConnected && data?.loading !== false && !error && !data?.loadFailed)) && (
              <CircularProgress size={20} sx={{ color: '#28aeb1' }} />
            )}
            <IconButton
              {...longPress}
              disabled={
                isAppHome &&
                (busy ||
                  !native?.bleConnected ||
                  !data ||
                  data.loading !== false ||
                  data.loadFailed ||
                  (data?.mode !== 1 && items.length >= limit))
              }
              aria-label={t(data?.mode === 1 ? 'peripheral.stopEnroll' : 'peripheral.enroll')}
              onClick={() => {
                if (!isAppHome) {
                  appOnly();
                  return;
                }
                if (longPressed.current) {
                  longPressed.current = false;
                  return;
                }
                act(() =>
                  request('credentialMode', { value: data?.mode === 1 ? (kind === 'fingerprint' ? 2 : 0) : 1 })
                );
              }}
            >
              {data?.mode === 1 ? <Close /> : <Add />}
            </IconButton>
          </>
        }
      />
      {isAppHome && <BleStatusBar deviceUUID={id} />}
      {error && (
        <Alert
          severity="error"
          sx={{ mx: '16px', mt: '8px', borderRadius: '12px' }}
          action={
            <Button
              onClick={() => {
                setError(false);
                if (!isAppHome) {
                  setReload((n) => n + 1);
                  return;
                }
                revision.current = -1;
                request('credentials', { kind })
                  .then(() => setError(false))
                  .catch(() => setError(true));
              }}
            >
              {t('peripheral.retry')}
            </Button>
          }
        >
          {t('lockSettings.failed')}
        </Alert>
      )}
      <Box sx={{ display: kind === 'fingerprint' ? 'flex' : 'block', alignItems: 'center', px: '16px', pt: '8px' }}>
        {illustration && (
          <Box
            component="img"
            src={illustration}
            alt={t(`accessCtl.auth.${credentialLabels[kind]}`)}
            sx={{
              display: 'block',
              width: kind === 'fingerprint' ? 95 : 300,
              height: kind === 'fingerprint' ? 120 : 300,
              flexShrink: 0,
              objectFit: 'contain',
              mx: 'auto',
              maxWidth: '100%',
              ...illustrationSx,
            }}
          />
        )}
        <Typography sx={{ px: '16px', py: '12px', fontSize: 15, color: ios.secondaryLabel, whiteSpace: 'pre-line' }}>
          {t(`peripheral.hint_${kind}`, { device: device?.deviceName || model })}
        </Typography>
      </Box>
      {items.length > 0 && (
        <SettingsGroup
          sx={{ mt: '12px' }}
          cardSx={{ '& .MuiDivider-root': { ...groupedRowsSx['& .MuiDivider-root'], ml: '64px' } }}
        >
          <List disablePadding>
            {items.map((item) => (
              <Box key={item.credentialId}>
                <ListItem
                  aria-disabled={offline}
                  onClick={() => {
                    if (!isAppHome) {
                      appOnly();
                      return;
                    }
                    if (offline) return;
                    setSelected(item);
                    setName(label(item));
                  }}
                  sx={{ cursor: offline ? 'default' : 'pointer' }}
                >
                  {kind === 'card' ? (
                    <Box
                      component="img"
                      src={nfcCardIcon}
                      alt=""
                      sx={{ width: 36, height: 36, objectFit: 'contain', mr: '12px', flexShrink: 0 }}
                    />
                  ) : (
                    <ItemIcon sx={{ fontSize: 36, color: ios.secondaryLabel, mr: '12px', flexShrink: 0 }} />
                  )}
                  <ListItemText
                    primary={label(item)}
                    primaryTypographyProps={{ sx: { fontSize: 17, fontWeight: 600, wordBreak: 'break-all' } }}
                    secondary={credentialDisplayId(kind, item.credentialId)}
                    secondaryTypographyProps={{
                      sx: { fontSize: 13, color: ios.secondaryLabel, wordBreak: 'break-all' },
                    }}
                  />
                </ListItem>
                <Divider variant="middle" />
              </Box>
            ))}
          </List>
        </SettingsGroup>
      )}
      {/* 一次性密码只走云端，不随蓝牙连接状态置灰 */}
      {kind === 'passcode' && supportsOtp(model) && <OtpPanel deviceUUID={id} sx={{ mt: '12px' }} />}
      <Drawer anchor="bottom" open={!!selected && !edit} onClose={() => !busy && setSelected(null)}>
        <List>
          <ListItem>
            <ListItemText
              sx={{ textAlign: 'center', color: 'text.secondary' }}
              primary={selected ? credentialDisplayId(kind, selected.credentialId) : ''}
            />
          </ListItem>
          <ListItem onClick={() => setEdit(true)} sx={{ color: 'primary.main' }}>
            <ListItemText sx={{ textAlign: 'center' }} primary={t('peripheral.rename')} />
          </ListItem>
          <ListItem onClick={remove} sx={{ color: 'error.main', pointerEvents: busy ? 'none' : 'auto' }}>
            <ListItemText sx={{ textAlign: 'center' }} primary={t('peripheral.delete')} />
          </ListItem>
          <ListItem onClick={() => !busy && setSelected(null)}>
            <ListItemText sx={{ textAlign: 'center' }} primary={t('deviceMember.opt.cancel')} />
          </ListItem>
        </List>
      </Drawer>
      {manualKind && (
        <>
          <Dialog
            open={manual}
            onClose={() => setManual(false)}
            fullWidth
            maxWidth="xs"
            PaperProps={{ sx: { borderRadius: 4 } }}
          >
            <DialogContent sx={{ p: 2.5 }}>
              <Typography sx={{ fontSize: 16, fontWeight: 700, color: 'text.primary' }}>
                {t('peripheral.manualName')}
              </Typography>
              <TextField
                fullWidth
                variant="standard"
                value={manualName}
                placeholder={t('peripheral.manualNameHint')}
                error={!!manualErrors.name}
                helperText={manualErrors.name || ' '}
                onChange={(e) => setManualName(e.target.value)}
                sx={{ mt: 1 }}
              />
              <Typography sx={{ mt: 1, fontSize: 16, fontWeight: 700, color: 'text.primary' }}>
                {t(kind === 'card' ? 'peripheral.manualCardId' : 'peripheral.manualPassword')}
              </Typography>
              <TextField
                fullWidth
                variant="standard"
                value={manualValue}
                placeholder={t(kind === 'card' ? 'peripheral.manualCardIdHint' : 'peripheral.manualPasswordHint')}
                error={!!manualErrors.value}
                helperText={manualErrors.value || ' '}
                inputProps={{
                  maxLength: manualCredentialMaxLength[kind],
                  inputMode: kind === 'card' ? 'text' : 'numeric',
                  autoCapitalize: 'off',
                  autoCorrect: 'off',
                  spellCheck: false,
                }}
                onChange={(e) => setManualValue(e.target.value.replace(kind === 'card' ? /[^0-9a-f]/gi : /\D/g, ''))}
                sx={{ mt: 1 }}
              />
              <Box sx={{ display: 'flex', gap: 1, mt: 2.5 }}>
                {[
                  ['peripheral.manualCancel', () => setManual(false), 700],
                  ['peripheral.batchAdd', startImport, 400],
                  ['peripheral.manualConfirm', confirmManual, 400],
                ].map(([text, onClick, fontWeight]) => (
                  <Button
                    key={text}
                    onClick={onClick}
                    sx={{ flex: 1, color: 'text.primary', fontSize: 17, fontWeight, textTransform: 'none' }}
                  >
                    {t(text)}
                  </Button>
                ))}
              </Box>
            </DialogContent>
          </Dialog>
          <Dialog
            open={!!data?.importing}
            PaperProps={{ elevation: 0, sx: { bgcolor: 'transparent', boxShadow: 'none' } }}
            slotProps={{ backdrop: { sx: { bgcolor: 'rgba(0, 0, 0, 0.2)' } } }}
          >
            <Box sx={{ p: 3, position: 'relative', width: 100, height: 100, boxSizing: 'content-box' }}>
              <CircularProgress
                variant="determinate"
                value={data?.importProgress || 0}
                size={100}
                sx={{ color: '#28aeb1' }}
              />
              <Typography
                sx={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 20,
                  fontWeight: 700,
                }}
              >
                {data?.importProgress || 0}%
              </Typography>
            </Box>
          </Dialog>
          <input ref={importFile} type="file" accept="application/json,.json" hidden onChange={readImport} />
        </>
      )}
      <Dialog open={edit} onClose={() => !busy && setEdit(false)} fullWidth maxWidth="xs">
        <DialogTitle>{t('peripheral.rename')}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            value={name}
            inputProps={{ maxLength: 256 }}
            onChange={(e) => setName(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setEdit(false)}>
            {t('deviceMember.opt.cancel')}
          </Button>
          <Button disabled={busy} onClick={rename}>
            {t('deviceMember.opt.ok')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
