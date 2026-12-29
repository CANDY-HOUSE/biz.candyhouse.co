import { notifyNative } from '@/services/appBridge';
import ActionMenu, { ActionMenuItem } from './ActionMenu';
import PageHeader from '@/components/PageHeader';
import { syncCredentials } from '@/services/credentialSync';
import { useContext, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  Divider,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import { Add, Close, Fingerprint, CreditCard, Dialpad, Face, BackHand, Smartphone } from '@mui/icons-material';
import { NameSheet, Sheet, SheetField, sheetCardSx } from '@/components/Sheet';
import { useSettingsBack, useSettingsSearchParams } from './settingsSubPage';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { isAppHome } from '@/services/deviceService';
import { appOperation } from '@/services/appOperations';
import {
  credentialItem,
  credentialDisplayId,
  credentialLabels,
  credentialPrefix,
  credentialImport,
  credentialName,
  credentialCountKey,
  credentialLimit,
  connectsOverAppBle,
  hubReachable,
  manualCredentialKinds,
  passcodeMaxLength,
  peripheralCapabilities,
} from '@/services/peripheralSettings';
import usePeripheralSettings from '@/hooks/usePeripheralSettings';
import { useAppOnlyNotice, useCloudReadable } from '@/hooks/useBleSnapshot';
import BleStatusBar from './BleStatusBar';
import AppPlusMenu from './AppPlusMenu';
import DeviceLinkIcons from './DeviceLinkIcons';
import { circleButtonSx, ios, illustrationSx } from '@/theme/appHomeStyle';
import SettingsGroup, { emptyNoteSx, groupedRowsSx, scrollPageSx } from './SettingsGroup';
import EditMark from './EditMark';
import OtpPanel, { supportsOtp } from './biz/device/OtpPanel';
import fingerImage from '@/assets/peripheral/gif_finger.gif';
import faceImage from '@/assets/peripheral/face_tips.png';
import faceProImage from '@/assets/peripheral/facepro_tips.png';
import palmImage from '@/assets/peripheral/palm_tips.png';
import palmProImage from '@/assets/peripheral/palmpro_tips.png';
import nfcCardIcon from '@/assets/peripheral/nfc_card.png';
import { useFailureToast, useOperationFailed } from '@/hooks/useFailureToast';
import { biz3utils } from '@/utils/biz3utils';

export default function AppCredentials() {
  const [params] = useSettingsSearchParams();
  const id = params.get('deviceUUID') || '';
  const kind = params.get('kind') || '';
  const deviceModel = params.get('deviceModel');
  const back = useSettingsBack();
  const { t } = useTranslation();
  const { gManageAuthData, gManageDevice, gStripe, setSnackbarValue } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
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
  const cloudReadable = useCloudReadable(id);
  // 蓝牙没连上时，APP 显示上次同步到云端的那份清单。
  const cloudList = cloudReadable && (!isAppHome || offline);
  // 蓝牙够不到、但设备已登录到 Hub：卡片和数字密码仍可经云端录入、改名、删除（数字密码还能在 APP 里输入），
  // 云端的清单跟着设备的回报同步。
  const viaHub = offline && cloudReadable && manualCredentialKinds.includes(kind) && hubReachable(device);
  // 设备最近一次报的这一种的数量
  const deviceCount = device?.stateInfo?.[credentialCountKey[kind]];
  // 在不在录入都以设备自己报的为准：经 Hub 时看它报到云端的，蓝牙连着时看它报给 APP 的
  const enrolling = viaHub ? gManageAuthData.enrollOf(kind, id) === true : data?.mode === 1;
  // 蓝牙连上后设备的清单要读几秒：读完之前继续显示云端那份，不闪成空白
  const bleRead = isAppHome && !offline && !!data && data.loading === false && !data.loadFailed;
  const items = (bleRead ? data.items : (cloudItems ?? data?.items)) || [];
  const appOnly = useAppOnlyNotice();
  const [names, setNames] = useState({});
  const [selected, setSelected] = useState(null);
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  // The list has been read (from the device over BLE in the APP, from the cloud otherwise) without a failure.
  const loaded = !error && (isAppHome && !offline ? bleRead : cloudItems !== null || !!data?.items);
  useFailureToast(error, 'components/AppCredentials');
  const [syncing, setSyncing] = useState(false);
  // 清单在读、或在和云端对：圈转在清单的位置。操作中的圈在被按的那颗按钮上。
  const reading =
    syncing ||
    (!error &&
      (isAppHome && !offline ? !bleRead && !data?.loadFailed : (!isAppHome || cloudList) && cloudItems === null));
  const alive = useRef(false);
  const queue = useRef(Promise.resolve());
  const revision = useRef(-1);
  const generation = useRef(0);
  const lastSynced = useRef(null);
  const manualKind = isAppHome && manualCredentialKinds.includes(kind);
  // 暗证番号的「+」是下拉菜单（在 APP 输入 / 在设备上输入）；卡片只有在设备上感应这一条路，点了就进录入
  const plusMenu = manualKind && kind === 'passcode';
  const [manual, setManual] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualValue, setManualValue] = useState('');
  const importFile = useRef(null);
  const importRevision = useRef(null);
  const pressTimer = useRef(null);
  const longPressed = useRef(false);
  const plus = useRef(null);
  const [menu, setMenu] = useState(false);
  /* notify：选错文件、超过上限这类要用户自己改的；importFailed：导入真的失败了 */
  const notify = (msg) => setSnackbarValue({ open: true, msg, severity: 'warning' });
  const importFailed = (reason, msg = t('peripheral.importFailed')) =>
    operationFailed('components/AppCredentials.import', reason, msg);
  useEffect(() => {
    if (data?.loadFailed || data?.failureRevision > 0) setError(true);
  }, [data?.failureRevision, data?.loadFailed]);
  const limit = credentialLimit[kind] || 100;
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
  // 换设备或种类才清空；重读时留着现有的清单，不闪成空白
  useEffect(() => setCloudItems(null), [id, kind]);
  // 设备的清单读到了就不再留云端那份：断线后不拿旧的那份盖掉它
  useEffect(() => {
    if (bleRead) setCloudItems(null);
  }, [bleRead]);
  useEffect(() => {
    if (!cloudReadable || !supported || bleRead) return;
    let active = true;
    // 常駐讀取：雲端那份變了（裝置逐條回報、別處登記、改名或刪除），整份新的清單推過來，同一個 callback 再收到一次。
    // reload（重試、經 Hub 操作之後）、deviceCount 變了、下面的補讀，都是改成常駐讀取之前就有的重讀，這裡沒有動。
    const release = gManageAuthData.getCredentials(id, kind, (reply) => {
      if (!active) return;
      if (!reply.success) {
        // 蓝牙连着时清单以设备为准，云端这份读不到不算失败
        if (cloudList) setError(reply);
        return;
      }
      const list = reply.data.items;
      setNames(
        Object.fromEntries(list.filter((item) => item.name).map((item) => [item.credentialId.toUpperCase(), item.name]))
      );
      setCloudItems(list);
    });
    return () => {
      active = false;
      release();
    };
  }, [id, kind, supported, reload, cloudList, cloudReadable, bleRead, deviceCount, gManageAuthData.getCredentials]);
  // 云端那份是设备逐条回报后才写的，比数量的回报晚一点：条数和设备报的对不上就隔 2 秒再读，
  // 设备每报一个新的数量最多读三次
  const catchUp = useRef({});
  useEffect(() => {
    if (!viaHub || cloudItems === null || deviceCount == null || cloudItems.length === deviceCount) return;
    if (catchUp.current.count !== deviceCount) catchUp.current = { count: deviceCount, tries: 0 };
    if (catchUp.current.tries >= 3) return;
    const timer = setTimeout(() => {
      catchUp.current.tries++;
      setReload((n) => n + 1);
    }, 2000);
    return () => clearTimeout(timer);
  }, [viaHub, cloudItems, deviceCount]);
  useEffect(() => {
    if (!isAppHome || !ready || !native?.bleConnected || !supported) return;
    let active = true;
    const attempt = ++generation.current;
    lastSynced.current = null;
    revision.current = -1;
    setError(false);
    request('credentials', { kind }).catch((e) => {
      if (active) setError(e || true);
    });
    return () => {
      active = false;
      if (generation.current === attempt) generation.current++;
      notifyNative('peripheralSettings', { deviceUUID: id, operation: 'credentialsClose', session });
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
      .catch((e) => {
        if (alive.current && expected === generation.current) {
          lastSynced.current = null;
          setError(e || true);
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
      importFailed(data.importError);
      return;
    }
    // Same as the retry action: read the whole list again after a JSON import.
    revision.current = -1;
    request('credentials', { kind }).catch((e) => setError(e || true));
  }, [data?.importRevision, data?.importing]);
  const label = (item) =>
    names[item.credentialId.toUpperCase()] || credentialItem(item).name || t(`peripheral.default_${kind}`);
  const act = async (task) => {
    if (busy || (!native?.bleConnected && !viaHub)) return;
    setBusy(true);
    setError(false);
    try {
      await task();
    } catch (e) {
      if (alive.current) setError(e || true);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const rename = () =>
    act(async () => {
      // 以清单里现在的这一条为准：选它之后蓝牙可能刚读到设备的清单，那份带着设备里存的名字 UUID
      const item = credentialItem(
        items.find((row) => row.credentialId.toUpperCase() === selected.credentialId.toUpperCase()) ?? selected
      );
      let { nameUUID } = item;
      // 名字在云端，靠设备里存的名字 UUID 对上。手上没有它（旧式明文名字，或清单是云端那份、不带它）
      // 就先给设备换一个新的：经 Hub 时走 Hub，否则走蓝牙。
      if (!nameUUID) {
        if (viaHub) {
          nameUUID = await gManageAuthData.renameOnDevice(kind, id, item.credentialId);
        } else {
          nameUUID = crypto.randomUUID();
          await request('credentialRename', { id: item.credentialId, nameUUID });
        }
      }
      await putName(item, nameUUID, name);
      if (alive.current) {
        setNames((old) => ({ ...old, [item.credentialId.toUpperCase()]: name }));
        setEdit(false);
        setSelected(null);
      }
    });
  const saveName = (item, nameUUID, value) => {
    const fields = {
      card: ['cardNameUUID', 'cardID'],
      fingerprint: ['fingerPrintNameUUID', 'fingerPrintID'],
      passcode: ['keyBoardPassCodeNameUUID', 'keyBoardPassCode'],
      face: ['faceNameUUID', 'faceID'],
      palm: ['palmNameUUID', 'palmID'],
    };
    const [nameKey, idKey] = fields[kind];
    return appOperation(
      'biometrics',
      {
        op: `${credentialPrefix(kind)}_putname`,
        [nameKey]: nameUUID,
        [idKey]: item.credentialId,
        name: value,
        ...(kind === 'card' ? { cardType: item.type } : { type: item.type }),
      },
      { deviceUUID: id, account }
    );
  };
  const putName = (...args) => enqueue(() => saveName(...args));
  const remove = () =>
    act(async () => {
      if (viaHub) {
        // 设备可能已经改了而后一步失败：成败都重读
        await gManageAuthData
          .deleteItem(kind, id, selected.credentialId)
          .finally(() => alive.current && setReload((n) => n + 1));
      } else {
        // 云端跟着蓝牙清单确认后的版本同步，人脸、手掌的删除通知也一样。
        await request('credentialDelete', { id: selected.credentialId });
      }
      if (alive.current) setSelected(null);
    });
  // 长按「+」（不在录入模式时）选一个 JSON 文件导入；导入本身需要蓝牙。
  const longPress = manualKind
    ? {
        onPointerDown: () => {
          longPressed.current = false;
          clearTimeout(pressTimer.current);
          if (enrolling || !native?.bleConnected) return;
          pressTimer.current = setTimeout(() => (longPressed.current = true), 500);
        },
        // 触摸按下不算用户手势，放开才算：选文件要在放开时打开
        onPointerUp: () => {
          clearTimeout(pressTimer.current);
          if (longPressed.current) importFile.current?.click();
        },
        onPointerLeave: () => clearTimeout(pressTimer.current),
        onPointerCancel: () => clearTimeout(pressTimer.current),
        onContextMenu: (event) => event.preventDefault(),
      }
    : {};
  useEffect(() => () => clearTimeout(pressTimer.current), []);
  const unreachable = offline && !viaHub;
  // 清单里的一条现在动得了：蓝牙读到了设备的清单，或经 Hub。蓝牙连着但还没读完时列的是云端那份，先不给动
  const canAct = !isAppHome || bleRead || viaHub;
  // 两条通道都不通时收起开着的面板和菜单
  useEffect(() => {
    if (!unreachable) return;
    setEdit(false);
    setSelected(null);
    setManual(false);
    setMenu(false);
  }, [unreachable]);
  /* 名称和号码都填了才能确定 */
  const manualReady = !!manualName.trim() && !!manualValue.trim();
  const confirmManual = () => {
    if (!manualReady) return;
    const value = biz3utils.formatPasscodeID(manualValue.trim());
    const nameValue = manualName.trim();
    act(async () => {
      if (viaHub) {
        await gManageAuthData
          .addPasscode(id, value)
          .then((added) => putName({ credentialId: value, type: 0 }, added.nameUUID, nameValue))
          .finally(() => alive.current && setReload((n) => n + 1));
      } else {
        // 设备只存名字 UUID，文字名存云端。先存名字：设备一报回这一条，清单同步时就读得到它。
        const nameUUID = crypto.randomUUID();
        await putName({ credentialId: value, type: 0 }, nameUUID, nameValue);
        // name 只给还不认 nameUUID 的旧版 APP 用
        await request('credentialAdd', { value, nameUUID, name: credentialName(nameValue) });
      }
      if (alive.current) setManual(false);
    });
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
      importFailed(readError, t('peripheral.importReadFailed'));
      return;
    }
    // A batch import replaces the device list (seen on Touch 2 Pro), so only the file must fit 1000 cards / 100 passcodes.
    if (payload.count > limit) {
      notify(t('peripheral.importOverLimit', { incoming: payload.count, limit }));
      return;
    }
    if (!native?.bleConnected) {
      notify(t('lockSettings.connectBluetooth'));
      return;
    }
    toggle(async () => {
      try {
        // 导入会换掉设备里整份清单：名字全部存好了才动设备，每次同时存 8 个
        for (let i = 0; i < payload.names.length && alive.current; i += 8) {
          await Promise.all(
            payload.names
              .slice(i, i + 8)
              .map(({ credentialId, nameUUID, name }) => saveName({ credentialId, type: 0 }, nameUUID, name))
          );
        }
        if (alive.current) await request('credentialImport', { data: payload.data });
      } catch (importError) {
        importFailed(importError);
      }
    });
  };
  // 「+ / ×」自己的操作在等设备：圈转在这颗按钮上
  const [toggling, setToggling] = useState(false);
  const toggle = (task) => {
    setToggling(true);
    act(task).finally(() => alive.current && setToggling(false));
  };
  // startedHere：这里经 Hub 让它进了录入，还没等到它退出。离开页面时还记着就再发一次退出
  //（设备已经报了没在录入的不会真的发）；Hub 不通时发不到，留着等它通了再说。蓝牙连着时「×」走蓝牙，这里不发。
  // 别处让它进的不归这里管，只有按「×」才退。
  const startedHere = useRef(false);
  const hubNow = useRef(viaHub);
  hubNow.current = viaHub;
  const enroll = () =>
    toggle(async () => {
      if (!viaHub) return request('credentialMode', { value: enrolling ? (kind === 'fingerprint' ? 2 : 0) : 1 });
      const on = !enrolling;
      if (on) startedHere.current = true;
      await gManageAuthData.setEnroll(kind, id, on);
      if (!on) startedHere.current = false;
    });
  useEffect(
    () => () => {
      if (!startedHere.current || !hubNow.current) return;
      startedHere.current = false;
      gManageAuthData
        .setEnroll(kind, id, false)
        .catch((e) => operationFailed('components/AppCredentials.stopEnroll', e));
    },
    [id, kind]
  );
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
    <Box
      sx={{
        ...scrollPageSx,
        pb: '32px',
      }}
    >
      <PageHeader
        onBack={back}
        centerTitle={
          <Typography>
            {items.length}/{limit}
          </Typography>
        }
        action={
          <>
            {isAppHome && device && (
              /* 与首页设备卡片同一组通道图标。不占宽度，标题保持居中 */
              <Box sx={{ width: 0, display: 'flex', justifyContent: 'flex-end' }}>
                <Stack direction="row" spacing="10px" alignItems="center" sx={{ flexShrink: 0, mr: '12px' }}>
                  <DeviceLinkIcons native={native} device={device} />
                </Stack>
              </Box>
            )}
            <IconButton
              {...longPress}
              /* 距右边 16px，与首页右上角的同一颗按钮对齐 */
              sx={{ ...circleButtonSx, mr: '16px' }}
              ref={plus}
              disabled={
                isAppHome &&
                (busy || (viaHub ? cloudItems === null : !bleRead) || (!enrolling && items.length >= limit))
              }
              aria-label={t(enrolling ? 'peripheral.stopEnroll' : 'peripheral.enroll')}
              onClick={() => {
                if (!isAppHome) {
                  appOnly();
                  return;
                }
                if (longPressed.current) {
                  longPressed.current = false;
                  return;
                }
                if (plusMenu && !enrolling) setMenu(true);
                else enroll();
              }}
            >
              {toggling ? <CircularProgress size={20} /> : enrolling ? <Close /> : <Add />}
            </IconButton>
            {plusMenu && (
              <AppPlusMenu
                anchorEl={plus.current}
                open={menu}
                onClose={() => setMenu(false)}
                items={[
                  {
                    label: t('peripheral.enterInApp'),
                    icon: <Smartphone sx={{ fontSize: 20 }} />,
                    onClick: () => {
                      setManualName('');
                      setManualValue('');
                      setManual(true);
                    },
                  },
                  {
                    label: t(
                      `peripheral.${peripheralCapabilities(model).includes('face') ? 'enterOnFace' : 'enterOnTouch'}`
                    ),
                    icon: <ItemIcon sx={{ fontSize: 20 }} />,
                    onClick: enroll,
                  },
                ]}
              />
            )}
          </>
        }
      />
      {isAppHome && connectsOverAppBle(model) && <BleStatusBar deviceUUID={id} />}
      {error && (
        <Button
          sx={{ mx: '16px', mt: '8px' }}
          onClick={() => {
            setError(false);
            if (!isAppHome || offline) {
              setReload((n) => n + 1);
              return;
            }
            revision.current = -1;
            request('credentials', { kind })
              .then(() => setError(false))
              .catch((e) => setError(e || true));
          }}
        >
          {t('bizui.common.retry')}
        </Button>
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
          /* 与下面「只能用一次」的一次性密码对着看：这里的一直能用，直到删除 */
          header={kind === 'passcode' && supportsOtp(model) ? t('peripheral.permanentPasscode') : undefined}
          sx={{ mt: '12px' }}
          cardSx={{ '& .MuiDivider-root': { ...groupedRowsSx['& .MuiDivider-root'], ml: '64px' } }}
        >
          <List disablePadding>
            {items.map((item) => (
              <Box key={item.credentialId}>
                <ListItem
                  aria-disabled={!canAct}
                  onClick={() => {
                    if (!isAppHome) {
                      appOnly();
                      return;
                    }
                    if (!canAct) return;
                    setSelected(item);
                    setName(label(item));
                  }}
                  sx={{ cursor: canAct ? 'pointer' : 'default' }}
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
                    primary={
                      <>
                        {label(item)}
                        <EditMark />
                      </>
                    }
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
      {reading && (
        <Box sx={emptyNoteSx}>
          <CircularProgress size={20} />
        </Box>
      )}
      {/* 读完了、一个都没有：留一张空卡片，和浏览器的表格同一个样子 */}
      {items.length === 0 && loaded && !reading && (
        <SettingsGroup
          header={kind === 'passcode' && supportsOtp(model) ? t('peripheral.permanentPasscode') : undefined}
          sx={{ mt: '12px' }}
        >
          <Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>
        </SettingsGroup>
      )}
      {/* 一次性密码只走云端，不随蓝牙连接状态置灰 */}
      {kind === 'passcode' && supportsOtp(model) && <OtpPanel deviceUUID={id} sx={{ mt: '12px' }} />}
      <ActionMenu
        open={!!selected && !edit}
        title={selected ? credentialDisplayId(kind, selected.credentialId) : ''}
        onClose={() => !busy && setSelected(null)}
      >
        <ActionMenuItem onClick={() => setEdit(true)}>{t('peripheral.rename')}</ActionMenuItem>
        <ActionMenuItem danger busy={busy} onClick={remove}>
          {t('peripheral.delete')}
        </ActionMenuItem>
      </ActionMenu>
      {plusMenu && (
        <Sheet
          open={manual}
          title={t('peripheral.default_passcode')}
          confirmLabel={t('bizui.common.confirm')}
          canConfirm={manualReady}
          busy={busy}
          onClose={() => setManual(false)}
          onConfirm={confirmManual}
        >
          <Box sx={sheetCardSx}>
            <SheetField
              autoFocus
              label={t('peripheral.manualName')}
              value={manualName}
              placeholder={t('peripheral.manualName')}
              onChange={setManualName}
              onEnter={confirmManual}
            />
            <SheetField
              label={t('peripheral.manualPassword')}
              value={manualValue}
              placeholder={t('peripheral.manualPassword')}
              maxLength={passcodeMaxLength}
              inputProps={{ inputMode: 'numeric' }}
              onChange={(value) => setManualValue(value.replace(/\D/g, ''))}
              onEnter={confirmManual}
            />
          </Box>
        </Sheet>
      )}
      {manualKind && (
        <>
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
                sx={{ color: 'primary.main' }}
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
      <NameSheet
        open={edit}
        title={t('peripheral.rename')}
        value={name}
        onChange={setName}
        busy={busy}
        canConfirm={canAct}
        onClose={() => setEdit(false)}
        onConfirm={rename}
      />
    </Box>
  );
}
