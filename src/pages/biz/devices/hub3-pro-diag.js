import PageHeader from '@/components/PageHeader';
import React, { useCallback, useContext, useEffect, useState } from 'react';
import { Box, Divider, List, ListItem, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { isAppHome } from '@/services/deviceService';
import { LogBootInfo, LogEmpty, LogFooter, LogTime, PAGE_SIZE, usePagedLog } from './hub3-pro-log-common';

const FILTER_TYPES = ['all', 'reset', 'ota_fail', 'connect'];
const TYPE_COLORS = { reset: 'warning.main', ota_fail: 'error.main', connect: 'info.main' };
const KNOWN_TYPES = Object.keys(TYPE_COLORS);

// esp_err_t：非负值按十六进制显示，负值（如 ESP_FAIL）按十进制
const formatErr = (err) => {
  if (typeof err !== 'number') return String(err ?? '-');
  return err >= 0 ? `0x${err.toString(16).toUpperCase()}` : String(err);
};

// 按类型把 data 转成可读描述，每个元素占一行；未知类型原样显示 data
const describeEvent = (item, t) => {
  const k = (key, opts) => t(`hub3ProDiag.${key}`, opts);
  const data = item.data || {};
  switch (item.type) {
    case 'reset':
      return [k('reasonLabel', { reason: t(`hub3ProDiag.reason.${data.reason}`, String(data.reason ?? '-')) })];
    case 'ota_fail':
      return [
        [
          k('stageLabel', { stage: t(`hub3ProDiag.stage.${data.stage}`, String(data.stage ?? '-')) }),
          k('otaLabel', { ota: t(`hub3ProDiag.ota.${data.ota}`, String(data.ota ?? '-')) }),
        ].join(' · '),
        [k('errCode', { code: formatErr(data.err) }), k('progress', { p: data.progress ?? '-' })].join(' · '),
      ];
    case 'connect': {
      // 连上云端时的连接信息：网络种类；WiFi 的 SSID 与频段；SIM 的电波与基站；未上报即被删除的事件条数
      const lines = [k('netLabel', { net: t(`hub3ProDiag.net.${data.net}`, String(data.net ?? '-')) })];
      const wifi = data.wifi || {};
      if (data.wifi) lines.push([`SSID ${wifi.ssid ?? '-'}`, wifi.band ?? '-'].join(' · '));
      const lte = data.lte || {};
      if (data.lte) {
        lines.push(
          [
            `RSSI ${lte.rssi ?? '-'} dBm`,
            `RSRP ${lte.rsrp ?? '-'} dBm`,
            `RSRQ ${lte.rsrq ?? '-'} dB`,
            `SINR ${lte.sinr ?? '-'} dB`,
          ].join(' · ')
        );
        lines.push(
          [
            `Cell ID ${lte.cellId ?? '-'}`,
            `TAC ${lte.tac ?? '-'}`,
            `PCI ${lte.pci ?? '-'}`,
            `EARFCN ${lte.earfcn ?? '-'}`,
            lte.band ?? '-',
          ].join(' · ')
        );
      }
      lines.push(k('droppedLabel', { n: data.dropped ?? 0 }));
      return lines;
    }
    default:
      return [JSON.stringify(data)];
  }
};

const Hub3ProDiagDetail = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { getHub3ProDiag } = useContext(GlobalStateContext).gManageGroup;
  const [searchParams] = useSearchParams();
  const deviceUUID = searchParams.get('deviceUUID');
  const isFromApp = searchParams.get('fromType') === 'app';

  const [filter, setFilter] = useState('all');

  const query = useCallback(
    (lastKey, cb) =>
      getHub3ProDiag({ deviceUUID, limit: PAGE_SIZE, type: filter === 'all' ? undefined : filter, lastKey }, cb),
    [deviceUUID, filter, getHub3ProDiag]
  );
  const { items, lastKey, loading, error, load } = usePagedLog(query);

  useEffect(() => {
    if (deviceUUID) load(null);
  }, [deviceUUID, load]);

  const handleFilterChange = (_, value) => {
    if (value && value !== filter) setFilter(value);
  };

  return (
    <Box sx={{ width: '100%', minHeight: '100vh', bgcolor: 'background.paper' }}>
      {(isAppHome || !isFromApp) && <PageHeader onBack={() => navigate(-1)} title={t('hub3ProDiag.title')} />}

      <Box sx={{ px: 2, py: 1 }}>
        <ToggleButtonGroup value={filter} exclusive fullWidth size="small" onChange={handleFilterChange}>
          {FILTER_TYPES.map((type) => (
            <ToggleButton key={type} value={type} disabled={loading} sx={{ px: 1, py: 0.5, fontSize: 12 }}>
              {type === 'all' ? t('hub3ProDiag.filter.all') : t(`hub3ProDiag.type.${type}`)}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>

      {items.length === 0 && !loading ? (
        <LogEmpty error={error} />
      ) : (
        <List>
          {items.map((item, index) => {
            const known = KNOWN_TYPES.includes(item.type);
            return (
              <React.Fragment key={`${item.ts}-${item.seq}-${index}`}>
                <ListItem sx={{ display: 'block', py: 1, px: 2 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1 }}>
                    <Typography
                      variant="body1"
                      sx={{ fontWeight: 500, color: known ? TYPE_COLORS[item.type] : 'title.main' }}
                    >
                      {known ? t(`hub3ProDiag.type.${item.type}`) : String(item.type ?? '-')}
                    </Typography>
                    <LogTime item={item} />
                  </Box>
                  {describeEvent(item, t).map((line, i) => (
                    <Typography key={i} variant="body2" sx={{ color: 'title.main', mt: 0.5, wordBreak: 'break-all' }}>
                      {line}
                    </Typography>
                  ))}
                  <LogBootInfo item={item} />
                </ListItem>
                <Divider variant="middle" sx={{ opacity: 0.4 }} />
              </React.Fragment>
            );
          })}
        </List>
      )}

      <LogFooter
        loading={loading}
        error={error}
        hasItems={items.length > 0}
        lastKey={lastKey}
        onLoadMore={() => load(lastKey)}
      />
    </Box>
  );
};

export default Hub3ProDiagDetail;
