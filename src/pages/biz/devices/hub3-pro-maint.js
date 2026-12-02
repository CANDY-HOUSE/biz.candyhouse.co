import PageHeader from '@/components/PageHeader';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Typography,
} from '@mui/material';
import { Refresh } from '@mui/icons-material';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { isAppHome } from '@/services/deviceService';
import { deviceDetailFor } from '@/services/deviceDetail';
import { gConfig } from '@/constants/gConfig';
import { getIotCallbacks, registerIotCallback, unregisterIotCallback } from '@/hooks/useIotCallbackRegistry';
import { netTypeLabel } from '@/components/Hub3ProNetworkSwitch';
import { modelNameByProductType } from '@/constants/sesameDeviceModel';

// 发出命令后等待设备回复的时长
const DEVICE_REPLY_TIMEOUT_MS = 10000;
const EMPTY = '—';
const { HUB3_ITEM_CODE_REBOOT, HUB3_ITEM_CODE_NET_INFO, HUB3_ITEM_CODE_DEVICE_INFO, HUB3_ITEM_CODE_PAIRED_INFO } =
  gConfig.cmdCode;

const sameUUID = (a, b) => !!a && !!b && String(a).toUpperCase() === String(b).toUpperCase();
const has = (v) => v !== undefined && v !== null && v !== '';
const show = (v, suffix = '') => (has(v) ? `${v}${suffix}` : EMPTY);
const formatTime = (ms) => (has(ms) ? new Date(Number(ms)).toLocaleString() : EMPTY);

// 秒数 → 「1天 2小时 3分 4秒」，省略前导 0 单位
const formatDuration = (t, seconds) => {
  if (!has(seconds)) return EMPTY;
  let s = Math.max(0, Math.floor(Number(seconds)));
  const parts = [
    ['d', Math.floor(s / 86400)],
    ['h', Math.floor((s % 86400) / 3600)],
    ['m', Math.floor((s % 3600) / 60)],
    ['s', s % 60],
  ];
  const first = parts.findIndex(([, n]) => n > 0);
  return parts
    .slice(first < 0 ? parts.length - 1 : first)
    .map(([unit, n]) => t(`hub3ProMaint.unit.${unit}`, { n }))
    .join(' ');
};

// 设备回复的网络名（eth / ethernet / wifi / lte）→ 显示名
const formatNet = (t, net) => {
  if (!has(net)) return EMPTY;
  return netTypeLabel(t, net === 'eth' ? 'ethernet' : net) || String(net);
};

const formatConnected = (t, v) => (has(v) ? t(v ? 'hub3ProMaint.connected' : 'hub3ProMaint.disconnected') : EMPTY);

// 发一条命令并等待同 op 的回复；只接收本设备、本页面发出后的回复，超时记为 timeout
const useDeviceCommand = (deviceUUID, op, send) => {
  const [state, setState] = useState({ loading: false, data: null, error: null });
  const pendingRef = useRef(false);
  const timerRef = useRef(null);
  const callbackRef = useRef(null);

  const request = useCallback(
    (iotPayload, onReply) => {
      if (!deviceUUID || pendingRef.current) return;
      const settle = (next) => {
        clearTimeout(timerRef.current);
        pendingRef.current = false;
        setState((prev) => ({ ...prev, loading: false, ...next }));
      };
      const handleReply = (uuid, message) => {
        if (!pendingRef.current || !sameUUID(uuid, deviceUUID)) return;
        const data = message?.payload ?? null;
        settle({ data, error: null });
        onReply?.(data);
      };
      callbackRef.current = handleReply;
      registerIotCallback(op, handleReply);
      pendingRef.current = true;
      setState((prev) => ({ ...prev, loading: true, error: null }));
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        if (pendingRef.current) settle({ error: 'timeout' });
      }, DEVICE_REPLY_TIMEOUT_MS);
      Promise.resolve(send(op, iotPayload)).catch(() => {
        if (pendingRef.current) settle({ error: 'failed' });
      });
    },
    [deviceUUID, op, send]
  );

  useEffect(
    () => () => {
      clearTimeout(timerRef.current);
      pendingRef.current = false;
      if (callbackRef.current && getIotCallbacks(op) === callbackRef.current) unregisterIotCallback(op);
    },
    [op]
  );

  return { ...state, request };
};

const Row = ({ label, value }) => (
  <>
    <ListItem sx={{ py: 0.75, px: 2, gap: 2 }}>
      <ListItemText primary={label} sx={{ flexShrink: 0, my: 0 }} />
      <Typography sx={{ color: 'title.other', textAlign: 'right', wordBreak: 'break-all' }}>{value}</Typography>
    </ListItem>
    <Divider variant="middle" sx={{ opacity: 0.4 }} />
  </>
);

const SubTitle = ({ children }) => (
  <Typography variant="body2" sx={{ px: 2, pt: 1.5, pb: 0.5, color: 'info.light', fontWeight: 500 }}>
    {children}
  </Typography>
);

// 分组标题栏：标题 + 状态（加载中 / 设备无应答）+ 刷新按钮
const SectionHeader = ({ title, loading, error, onRefresh, disabled }) => {
  const { t } = useTranslation();
  return (
    <Box sx={{ bgcolor: 'secondary.main', display: 'flex', alignItems: 'center', pl: 2, pr: 1, minHeight: 40 }}>
      <Typography sx={{ fontWeight: 500, flex: 1 }}>{title}</Typography>
      {!loading && error && (
        <Typography variant="body2" sx={{ color: 'error.main', mr: 1 }}>
          {t(error === 'timeout' ? 'hub3ProMaint.noReply' : 'hub3ProMaint.sendFailed')}
        </Typography>
      )}
      {onRefresh &&
        (loading ? (
          <CircularProgress size={20} sx={{ m: 1 }} />
        ) : (
          <IconButton size="small" onClick={onRefresh} disabled={disabled} aria-label={t('hub3ProMaint.refresh')}>
            <Refresh />
          </IconButton>
        ))}
    </Box>
  );
};

// 资源信息（9.5）：CPU 为各核最近 10 秒的使用率
const kb = (bytes) => `${Math.round(Number(bytes) / 1024)} KB`;
const formatCpu = (cpu) => (Array.isArray(cpu) && cpu.length ? cpu.map((v) => `${v}%`).join(' / ') : EMPTY);
const formatMem = (k, mem) => {
  if (!mem || !has(mem.usedPct)) return EMPTY;
  return `${mem.usedPct}% · ${k('free')} ${kb(mem.free)} · ${k('minFree')} ${kb(mem.minFree)}`;
};
const formatNvs = (k, nvs) => {
  if (!nvs) return EMPTY;
  const state = nvs.ok
    ? k('nvsOk')
    : nvs.rebuilt
      ? k('nvsRebuilt')
      : `${k('nvsError')}${nvs.error ? ` ${nvs.error}` : ''}`;
  const usage = has(nvs.usedPct) ? ` · ${nvs.usedPct}% · ${nvs.used} / ${nvs.total} ${k('entries')}` : '';
  return `${state}${usage}`;
};

const DeviceInfoRows = ({ data }) => {
  const { t } = useTranslation();
  const k = (key) => t(`hub3ProMaint.deviceInfo.${key}`);
  const d = data || {};
  return (
    <List disablePadding>
      <Row label={k('fw')} value={show(d.fw)} />
      <Row label={k('deviceTime')} value={formatTime(d.deviceTime)} />
      <Row label={k('bootTime')} value={formatTime(d.bootTime)} />
      <Row label={k('uptime')} value={formatDuration(t, d.uptimeS)} />
      <Row label={k('tempC')} value={show(d.tempC, ' °C')} />
      <Row label={k('netActive')} value={formatNet(t, d.netActive)} />
      <Row label={k('netSince')} value={formatTime(d.netSince)} />
      <Row label={k('cpu')} value={formatCpu(d.cpu)} />
      <Row label={k('mem')} value={formatMem(k, d.mem)} />
      <Row label={k('nvs')} value={formatNvs(k, d.nvs)} />
    </List>
  );
};

const PairedInfoRows = ({ data }) => {
  const { t } = useTranslation();
  const k = (key) => t(`hub3ProMaint.pairedInfo.${key}`);
  const devices = Array.isArray(data?.devices) ? data.devices : null;
  if (devices && devices.length === 0) {
    return <Typography sx={{ px: 2, py: 1.5, color: 'title.other' }}>{k('none')}</Typography>;
  }
  return (
    <List disablePadding>
      {(devices || []).map((dev) => (
        <React.Fragment key={dev.uuid}>
          <SubTitle>{modelNameByProductType[dev.type] || `${k('type')} ${show(dev.type)}`}</SubTitle>
          <Row label={k('uuid')} value={show(dev.uuid)} />
          <Row label={k('connected')} value={formatConnected(t, dev.connected)} />
          <Row label={k('rssi')} value={show(dev.rssi, ' dBm')} />
          <Row label={k('fw')} value={show(dev.fw)} />
        </React.Fragment>
      ))}
    </List>
  );
};

const NetInfoRows = ({ data }) => {
  const { t } = useTranslation();
  const k = (key) => t(`hub3ProMaint.netInfo.${key}`);
  const d = data || {};
  const wifi = d.wifi || {};
  const lte = d.lte || {};
  const eth = d.eth || {};
  const mccMnc = has(lte.mcc) || has(lte.mnc) ? `${show(lte.mcc)} / ${show(lte.mnc)}` : EMPTY;
  return (
    <List disablePadding>
      <Row label={k('active')} value={formatNet(t, d.active)} />
      <Row label={k('since')} value={formatTime(d.since)} />

      <SubTitle>{k('wifi')}</SubTitle>
      <Row label={k('connected')} value={formatConnected(t, wifi.connected)} />
      <Row label={k('ssid')} value={show(wifi.ssid)} />
      <Row label={k('band')} value={show(wifi.band)} />
      <Row label={k('channel')} value={show(wifi.channel)} />
      <Row label={k('rssi')} value={show(wifi.rssi, ' dBm')} />

      <SubTitle>{k('lte')}</SubTitle>
      <Row label={k('connected')} value={formatConnected(t, lte.connected)} />
      <Row label={k('iccid')} value={show(lte.iccid)} />
      <Row label={k('imsi')} value={show(lte.imsi)} />
      <Row label={k('mccMnc')} value={mccMnc} />
      <Row label={k('carrier')} value={show(lte.carrier)} />
      <Row label={k('apn')} value={show(lte.apn)} />
      <Row label={k('cellId')} value={show(lte.cellId)} />
      <Row label={k('tac')} value={show(lte.tac)} />
      <Row label={k('earfcn')} value={show(lte.earfcn)} />
      <Row label={k('pci')} value={show(lte.pci)} />
      <Row label={k('band')} value={show(lte.band)} />
      <Row label={k('rssi')} value={show(lte.rssi, ' dBm')} />
      <Row label={k('rsrp')} value={show(lte.rsrp, ' dBm')} />
      <Row label={k('rsrq')} value={show(lte.rsrq, ' dB')} />
      <Row label={k('sinr')} value={show(lte.sinr, ' dB')} />

      <SubTitle>{k('eth')}</SubTitle>
      <Row label={k('connected')} value={formatConnected(t, eth.connected)} />
    </List>
  );
};

const Hub3ProMaintDetail = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { gManageDevice, gIot, setSnackbarValue } = useContext(GlobalStateContext);
  const [searchParams] = useSearchParams();
  const did = searchParams.get('deviceUUID') || '';
  const isFromApp = searchParams.get('fromType') === 'app';

  const currentDevice = useMemo(
    () => (did ? deviceDetailFor(did, gManageDevice.deviceStatus, gManageDevice.companyDevices) : {}),
    [did, gManageDevice.deviceStatus, gManageDevice.companyDevices]
  );
  const deviceUUID = currentDevice.deviceUUID || did;
  const secretKey = currentDevice.secretKey;

  // 同时让服务端为本连接订阅该设备的上报
  useEffect(() => {
    if (did) gManageDevice.getDeviceStatus(did);
  }, [did, gManageDevice.getDeviceStatus]);

  // Hub3 Pro 自身既是命令目标也是 Hub，device_id 与 hub3_id 都是自己的 uuid
  const send = useCallback(
    (cmd, iotPayload) =>
      gIot.sendCommandToHub3WithConnectionId({
        device_id: deviceUUID,
        hub3_id: deviceUUID,
        cmd,
        secretKey,
        iotPayload,
      }),
    [gIot, deviceUUID, secretKey]
  );

  const deviceInfo = useDeviceCommand(deviceUUID, HUB3_ITEM_CODE_DEVICE_INFO, send);
  const netInfo = useDeviceCommand(deviceUUID, HUB3_ITEM_CODE_NET_INFO, send);
  const pairedInfo = useDeviceCommand(deviceUUID, HUB3_ITEM_CODE_PAIRED_INFO, send);
  const reboot = useDeviceCommand(deviceUUID, HUB3_ITEM_CODE_REBOOT, send);
  const ready = !!deviceUUID && !!secretKey;

  const autoLoadedRef = useRef(false);
  const requestDeviceInfo = deviceInfo.request;
  const requestNetInfo = netInfo.request;
  const requestPairedInfo = pairedInfo.request;
  // 卸载时各命令会注销回调并放弃等待中的请求，重新挂载时需要重新自动查询
  useEffect(
    () => () => {
      autoLoadedRef.current = false;
    },
    []
  );
  useEffect(() => {
    if (!ready || autoLoadedRef.current) return;
    autoLoadedRef.current = true;
    requestDeviceInfo();
    requestNetInfo();
    requestPairedInfo();
  }, [ready, requestDeviceInfo, requestNetInfo, requestPairedInfo]);

  // 待确认的重启方式：'app' | 'os' | null
  const [confirmKind, setConfirmKind] = useState(null);
  const [rebootResult, setRebootResult] = useState(null);

  const handleReboot = () => {
    const kind = confirmKind;
    setConfirmKind(null);
    setRebootResult(null);
    reboot.request({ kind: gConfig.hub3RebootKind[kind] }, (data) => {
      const accepted = data?.accepted === true;
      const msg = accepted
        ? t('hub3ProMaint.reboot.accepted')
        : t('hub3ProMaint.reboot.rejected', { error: data?.error || EMPTY });
      setRebootResult({ accepted, msg });
      setSnackbarValue({
        open: true,
        severity: accepted ? 'success' : 'error',
        logScope: 'pages/hub3-pro-maint.reboot',
        msg,
      });
    });
  };

  return (
    <Box sx={{ width: '100%', minHeight: '100vh', bgcolor: 'background.paper', pb: 3 }}>
      {(isAppHome || !isFromApp) && <PageHeader onBack={() => navigate(-1)} title={t('hub3ProMaint.title')} />}

      <SectionHeader
        title={t('hub3ProMaint.deviceInfo.title')}
        loading={deviceInfo.loading}
        error={deviceInfo.error}
        onRefresh={() => requestDeviceInfo()}
        disabled={!ready}
      />
      <DeviceInfoRows data={deviceInfo.data} />

      <SectionHeader
        title={t('hub3ProMaint.netInfo.title')}
        loading={netInfo.loading}
        error={netInfo.error}
        onRefresh={() => requestNetInfo()}
        disabled={!ready}
      />
      <NetInfoRows data={netInfo.data} />

      <SectionHeader
        title={t('hub3ProMaint.pairedInfo.title')}
        loading={pairedInfo.loading}
        error={pairedInfo.error}
        onRefresh={() => requestPairedInfo()}
        disabled={!ready}
      />
      <PairedInfoRows data={pairedInfo.data} />

      <SectionHeader title={t('hub3ProMaint.reboot.title')} loading={reboot.loading} error={reboot.error} />
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, p: 2 }}>
        <Button variant="outlined" disabled={!ready || reboot.loading} onClick={() => setConfirmKind('app')}>
          {t('hub3ProMaint.reboot.app')}
        </Button>
        <Button
          variant="outlined"
          color="error"
          disabled={!ready || reboot.loading}
          onClick={() => setConfirmKind('os')}
        >
          {t('hub3ProMaint.reboot.os')}
        </Button>
        {!reboot.loading && rebootResult && (
          <Typography variant="body2" sx={{ color: rebootResult.accepted ? 'success.main' : 'error.main' }}>
            {rebootResult.msg}
          </Typography>
        )}
      </Box>

      <Dialog open={!!confirmKind} onClose={() => setConfirmKind(null)}>
        <DialogTitle>{confirmKind && t(`hub3ProMaint.reboot.${confirmKind}`)}</DialogTitle>
        <DialogContent>
          <DialogContentText>{confirmKind && t(`hub3ProMaint.reboot.confirm_${confirmKind}`)}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmKind(null)}>{t('hub3ProMaint.cancel')}</Button>
          <Button color="error" onClick={handleReboot}>
            {t('hub3ProMaint.reboot.confirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default Hub3ProMaintDetail;
