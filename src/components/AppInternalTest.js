import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, ButtonBase, Drawer, IconButton, Typography } from '@mui/material';
import { CheckRounded, Close } from '@mui/icons-material';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import useAppLayer from '@/hooks/useAppLayer';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { onNativeEvent, requestNative } from '@/services/appBridge';
import { deviceService } from '@/services/deviceService';
import { isStaffEmail } from '@/services/staffAccount';
import Segmented from '@/components/Segmented';
import SettingsGroup from '@/components/SettingsGroup';
import { SheetAction } from '@/components/Sheet';
import { hairline, ios } from '@/theme/appHomeStyle';

// Internal tool: texts stay as in the former native sheet. Counter, selection and intervals persist per install.
const storeKey = 'sesame.internalTest';
const readStore = () => {
  try {
    return JSON.parse(localStorage.getItem(storeKey)) || {};
  } catch (_) {
    return {};
  }
};
const writeStore = (value) => {
  try {
    localStorage.setItem(storeKey, JSON.stringify(value));
  } catch (_) {
    /* Preferences are a convenience; the test still runs without them. */
  }
};
const dividedSx = { '& > :not(:last-child)': { borderBottom: hairline } };
const cardTextSx = { px: '16px', py: '12px', fontSize: 14, color: ios.secondaryLabel };
const stepSx = {
  width: 32,
  height: 32,
  borderRadius: '50%',
  bgcolor: ios.fill,
  fontSize: 18,
  color: ios.label,
  '&.Mui-disabled': { opacity: 0.3 },
};

function InternalTestSheet({ onClose }) {
  const { gManageDevice } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const [locks, setLocks] = useState([]);
  const [prefs, setPrefs] = useState(readStore);
  const [running, setRunning] = useState(false);
  const [firmwareDir, setFirmwareDir] = useState('prod');
  const [identifyId, setIdentifyId] = useState('');
  const [build, setBuild] = useState('Build: 加载中…');
  const identifyIdRef = useRef(null);
  const session = useRef(0);
  const count = prefs.count || 0;
  const selected = locks.find((lock) => lock.deviceUUID === prefs.selectedId) || locks[0];
  const interval = (id) => Math.max(1, prefs.intervals?.[id] || 1);
  const name = (id) => {
    const device = gManageDevice.companyDevices.find((item) => item.deviceUUID?.toUpperCase() === id);
    return device?.deviceName || device?.deviceModel || id;
  };
  const save = (update) =>
    setPrefs((previous) => {
      const next = update(previous);
      writeStore(next);
      return next;
    });
  // Keep the id on one line; shrink the font only as far as its length requires.
  useLayoutEffect(() => {
    const node = identifyIdRef.current;
    if (!node) return;
    node.style.fontSize = '';
    if (!node.clientWidth || node.scrollWidth <= node.clientWidth) return;
    const base = parseFloat(getComputedStyle(node).fontSize);
    node.style.fontSize = `${Math.floor(((base * node.clientWidth) / node.scrollWidth) * 10) / 10}px`;
  }, [identifyId]);
  useEffect(() => {
    requestNative('internalTest', { operation: 'devices' })
      .then(({ data }) => setLocks(data || []))
      .catch((error) => operationFailed('components/AppInternalTest.devices', error));
    requestNative('internalTest', { operation: 'firmwareDir' })
      .then(({ data }) => setFirmwareDir(data.firmwareDir))
      .catch((error) => operationFailed('components/AppInternalTest.firmwareDir', error));
    requestNative('pushInfo')
      .then(({ data }) => setIdentifyId(data.appIdentifyId || ''))
      .catch((error) => operationFailed('components/AppInternalTest.pushInfo', error));
    // Same source as the bottom-left build info bar.
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 6000);
    fetch(`${window.location.origin}/version.json`, { cache: 'no-store', signal: abort.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((info) =>
        setBuild(`Build: ${info.buildTime || '--'} ${info.gitHash || '--'}\nVersion: ${info.version || '--'}`)
      )
      .catch((error) => setBuild(`Build: 获取失败 (${error.name || 'Error'})`))
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      abort.abort();
    };
  }, []);
  useEffect(() => {
    if (!running || !selected) return;
    const id = ++session.current;
    const device = selected;
    const record = () => {
      if (session.current === id) save((previous) => ({ ...previous, count: (previous.count || 0) + 1 }));
    };
    // Sesame 5 family counts lock state changes; Bot 2 family counts successful clicks.
    let last = deviceService.getSnapshot()[device.deviceUUID]?.bleState;
    const offState =
      device.action === 'toggle'
        ? deviceService.subscribe(() => {
            const state = deviceService.getSnapshot()[device.deviceUUID]?.bleState;
            if (session.current !== id || state === last) return;
            last = state;
            if (state === 'locked' || state === 'unlocked') record();
          })
        : () => {};
    let wakeLock;
    navigator.wakeLock
      ?.request('screen')
      .then((lock) => {
        if (session.current === id) wakeLock = lock;
        else lock.release();
      })
      .catch(() => {});
    let next = performance.now();
    let timer;
    const tick = () => {
      if (session.current !== id) return;
      next += interval(device.deviceUUID) * 1000;
      requestNative('internalTest', { operation: 'run', deviceUUID: device.deviceUUID })
        .then(() => device.action === 'click' && record())
        .catch((error) => {
          if (session.current === id) operationFailed('components/AppInternalTest.run', error);
        });
      timer = setTimeout(tick, Math.max(0, next - performance.now()));
    };
    tick();
    // Unmounting with the sheet stops the loop, like the former dialog's dismiss.
    return () => {
      session.current++;
      clearTimeout(timer);
      offState();
      wakeLock?.release().catch(() => {});
    };
  }, [running]);
  useEffect(() => onNativeEvent(({ type }) => type === 'pause' && onClose()), [onClose]);
  const choose = (lock) => {
    if (running) return;
    save((previous) => ({
      ...previous,
      selectedId: lock.deviceUUID,
      count: selected?.deviceUUID === lock.deviceUUID ? previous.count : 0,
    }));
  };
  const step = (lock, delta) =>
    save((previous) => ({
      ...previous,
      intervals: { ...previous.intervals, [lock.deviceUUID]: Math.max(1, interval(lock.deviceUUID) + delta) },
    }));
  const reset = () => {
    if (running) return;
    save(() => ({ count: 0 }));
  };
  const changeFirmware = (value) => {
    const previous = firmwareDir;
    setFirmwareDir(value);
    requestNative('internalTest', { operation: 'firmwareDir', value })
      .then(({ data }) => setFirmwareDir(data.firmwareDir))
      .catch((error) => {
        setFirmwareDir(previous);
        operationFailed('components/AppInternalTest.firmwareDir', error);
      });
  };
  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', pt: 1.5, color: ios.label }}>
      <Box sx={{ position: 'relative', mx: '16px', pb: 1.5, textAlign: 'center' }}>
        <Typography sx={{ fontSize: 17, fontWeight: 600 }}>内部测试</Typography>
        <IconButton
          aria-label="返回"
          disableRipple
          onClick={onClose}
          sx={{ position: 'absolute', right: 0, top: '50%', transform: 'translateY(-70%)', p: 0.5, color: ios.label }}
        >
          <Close />
        </IconButton>
      </Box>
      <Box sx={{ flex: 1, overflowY: 'auto', pb: 3, userSelect: 'text' }}>
        <SettingsGroup
          header="开关锁强度测试"
          footer={`${selected ? name(selected.deviceUUID) : '未选择'}, ${selected ? interval(selected.deviceUUID) : 1}s toggle　开关锁次数: ${count} 次`}
          cardSx={{ maxHeight: 280, overflowY: 'auto', ...dividedSx }}
        >
          {locks.map((lock) => {
            const chosen = selected === lock;
            const editable = !running && chosen;
            return (
              <Box
                key={lock.deviceUUID}
                onClick={() => choose(lock)}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  minHeight: 52,
                  px: '16px',
                  opacity: running ? 0.6 : 1,
                }}
              >
                <Typography sx={{ flex: 1, minWidth: 0, fontSize: 16 }}>{name(lock.deviceUUID)}</Typography>
                {chosen && (
                  <>
                    <ButtonBase
                      disabled={!editable}
                      onClick={(event) => {
                        event.stopPropagation();
                        step(lock, -1);
                      }}
                      sx={stepSx}
                    >
                      −
                    </ButtonBase>
                    <Typography sx={{ minWidth: 32, textAlign: 'center', fontSize: 14, color: ios.secondaryLabel }}>
                      {interval(lock.deviceUUID)}s
                    </Typography>
                    <ButtonBase
                      disabled={!editable}
                      onClick={(event) => {
                        event.stopPropagation();
                        step(lock, 1);
                      }}
                      sx={stepSx}
                    >
                      +
                    </ButtonBase>
                    <CheckRounded sx={{ fontSize: 22, color: ios.tint }} />
                  </>
                )}
              </Box>
            );
          })}
        </SettingsGroup>
        <SettingsGroup cardSx={dividedSx}>
          <SheetAction disabled={running || !selected} onClick={() => setRunning(true)}>
            开始
          </SheetAction>
          <SheetAction disabled={!running} onClick={() => setRunning(false)}>
            停止
          </SheetAction>
          <SheetAction disabled={running} onClick={reset}>
            重置
          </SheetAction>
        </SettingsGroup>
        <SettingsGroup header="固件资源环境切换" cardSx={{ px: '16px', py: '10px' }}>
          <Segmented
            fill
            value={firmwareDir}
            options={[
              { value: 'dev', label: 'dev' },
              { value: 'prod', label: 'prod' },
            ]}
            onChange={changeFirmware}
          />
        </SettingsGroup>
        <SettingsGroup header="AppIdentifyId">
          <Typography ref={identifyIdRef} sx={{ ...cardTextSx, whiteSpace: 'nowrap' }}>
            {identifyId}
          </Typography>
        </SettingsGroup>
        <SettingsGroup header="Biz3">
          <Typography sx={{ ...cardTextSx, lineHeight: 1.6, whiteSpace: 'pre-line' }}>
            {`Base URL: ${window.location.origin}\n${build}`}
          </Typography>
        </SettingsGroup>
      </Box>
    </Box>
  );
}

/** Opened by a long press in the middle of the home header. Staff only: it runs a lock in a loop and switches
 *  where firmware is downloaded from. */
export default function AppInternalTest() {
  const { gManageEmployee } = useContext(GlobalStateContext);
  const staff = isStaffEmail(gManageEmployee?.currentUserProfile?.email);
  const [open, setOpen] = useState(false);
  const close = useRef(() => setOpen(false)).current;
  useAppLayer(open && staff, close);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('app-internal-test', show);
    return () => window.removeEventListener('app-internal-test', show);
  }, []);
  return (
    <Drawer
      anchor="bottom"
      open={open && staff}
      onClose={close}
      slotProps={{ backdrop: { sx: { bgcolor: 'rgba(0, 0, 0, 0.35)' } } }}
      PaperProps={{
        sx: {
          height: 'calc(100% - 40px)',
          borderRadius: '16px 16px 0 0',
          bgcolor: ios.background,
          backgroundImage: 'none',
        },
      }}
    >
      {open && staff && <InternalTestSheet onClose={close} />}
    </Drawer>
  );
}
