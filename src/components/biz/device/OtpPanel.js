import { useCallback, useContext, useEffect, useRef, useState } from 'react';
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
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  TextField,
  Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { gConfig } from '@constants/gConfig';
import { ios } from '@/theme/appHomeStyle';
import SettingsGroup from '@/components/SettingsGroup';

// 固件支持一次性按键密码（OTP）的键盘机型：Touch 1 Pro、Face 1 Pro、Face 1 Pro AI（SesameOS3_OM6621_2933 docs/otp）。
// Touch 2 Pro、Face 2 Pro 系列和 Face 3 是另一套固件，暂不支持。
const OTP_MODELS = [
  gConfig.sesameDeviceModel.ssm_touch_pro,
  gConfig.sesameDeviceModel.sesame_face_pro,
  gConfig.sesameDeviceModel.sesame_face_pro_ai,
];
export const supportsOtp = (model) => OTP_MODELS.includes(model);

const PAGE_SIZE = 50;
const LABEL_MAX = 64;
const COUNT_MAX = 20;
// 后端签发要 Invoke 另一个 Lambda，给足时间；超时后忽略迟到的回包
const TIMEOUT_MS = 30000;

// 12 位号码按 4-4-4 分组显示：000157702457 → 0001-5770-2457
export const formatOtp = (passcode) => String(passcode || '').replace(/(\d{4})(?=\d)/g, '$1-');

// 签发记录的状态（后端 getOtps 给出，是云端根据已上传的开锁历史得到的）：
// unused 有效；used 已使用；expired 已有编号大 32 以上的号码被使用；revoked 签发后设备重新注册过。
// 旧版后端不带 status，按有没有 usedAt 判断。
const OTP_STATUSES = ['unused', 'used', 'expired', 'revoked'];
const otpStatus = (item) => (OTP_STATUSES.includes(item.status) ? item.status : item.usedAt ? 'used' : 'unused');

const statusChipSx = {
  flexShrink: 0,
  fontSize: 12,
  px: 1,
  py: 0.25,
  borderRadius: '8px',
  whiteSpace: 'nowrap',
};
const statusColors = {
  unused: { bgcolor: ios.tintFill, color: ios.tint },
  used: { bgcolor: ios.fill, color: ios.secondaryLabel },
  expired: { bgcolor: ios.redFill, color: ios.red },
  revoked: { bgcolor: ios.redFill, color: ios.red },
};

const errorKey = (code) => {
  if (code === 403) return 'otp.error.forbidden';
  if (code === 404) return 'otp.error.notRegistered';
  if (code === 400) return 'otp.error.invalid';
  if (code === 'timeout') return 'otp.error.timeout';
  return 'otp.error.failed';
};

const writeClipboard = async (text) => {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      /* 不支持时退回 execCommand */
    }
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(area);
  if (!ok) throw new Error('copy failed');
};

const codeSx = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  letterSpacing: '0.04em',
  whiteSpace: 'nowrap',
};

// 发一次请求，超时或组件已换设备时丢弃回包
const useOtpRequest = () => {
  const token = useRef(0);
  useEffect(() => () => token.current++, []);
  return useCallback((send, onDone) => {
    const mine = ++token.current;
    const timer = setTimeout(() => {
      if (mine === token.current) {
        token.current++;
        onDone({ code: 'timeout', success: false, data: {} });
      }
    }, TIMEOUT_MS);
    send((response) => {
      if (mine !== token.current) return;
      clearTimeout(timer);
      token.current++;
      onDone(response);
    });
    return () => {
      clearTimeout(timer);
      if (mine === token.current) token.current++;
    };
  }, []);
};

function CopyButton({ code, label }) {
  const { t } = useTranslation();
  const { setSnackbarValue } = useContext(GlobalStateContext);
  return (
    <IconButton
      size="small"
      aria-label={label || t('otp.copy')}
      onClick={(event) => {
        event.stopPropagation();
        writeClipboard(String(code))
          .then(() => setSnackbarValue({ open: true, msg: t('otp.copied'), severity: 'success' }))
          .catch(() => setSnackbarValue({ open: true, msg: t('otp.copyFailed'), severity: 'error' }));
      }}
      sx={{ color: ios.tint, flexShrink: 0 }}
    >
      <ContentCopyIcon fontSize="small" />
    </IconButton>
  );
}

function UsageNotes() {
  const { t } = useTranslation();
  return (
    <Box sx={{ mt: 2 }}>
      <Typography sx={{ fontSize: 14, fontWeight: 600, color: 'text.primary' }}>{t('otp.usage.title')}</Typography>
      <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5, color: 'text.secondary', fontSize: 13, lineHeight: 1.6 }}>
        {['enter', 'once', 'expire'].map((key) => (
          <li key={key}>{t(`otp.usage.${key}`)}</li>
        ))}
      </Box>
    </Box>
  );
}

function IssueDialog({ open, deviceUUID, onClose, onIssued }) {
  const { t } = useTranslation();
  const { gManageAuthData, setSnackbarValue } = useContext(GlobalStateContext);
  const request = useOtpRequest();
  const [label, setLabel] = useState('');
  const [count, setCount] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const n = Number(count);
  const countValid = Number.isInteger(n) && n >= 1 && n <= COUNT_MAX;

  useEffect(() => {
    if (!open) return;
    setLabel('');
    setCount('1');
    setBusy(false);
    setError(null);
    setResult(null);
  }, [open]);

  const issue = () => {
    if (busy || !countValid) return;
    setBusy(true);
    setError(null);
    request(
      (cb) => gManageAuthData.issueOtp({ deviceUUID, label: label.trim(), n }, cb),
      (response) => {
        setBusy(false);
        if (response.code === 200 && Array.isArray(response.data?.items)) {
          setResult(response.data.items);
          onIssued();
          return;
        }
        setError(errorKey(response.code));
        // 超时时云端可能已签发，刷新列表让用户确认
        if (response.code === 'timeout') onIssued();
      }
    );
  };

  // 全部复制：名称、各号码（分组显示，分隔符不用输入）和操作说明，方便直接转发给使用者
  const copyAll = () => {
    const lines = [
      ...(label.trim() ? [label.trim()] : []),
      ...result.map((item) => formatOtp(item.passcode)),
      '',
      t('otp.usage.enter'),
      t('otp.usage.once'),
    ];
    writeClipboard(lines.join('\n'))
      .then(() => setSnackbarValue({ open: true, msg: t('otp.copied'), severity: 'success' }))
      .catch(() => setSnackbarValue({ open: true, msg: t('otp.copyFailed'), severity: 'error' }));
  };

  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      fullWidth
      maxWidth="xs"
      PaperProps={{ sx: { borderRadius: 4 } }}
    >
      <DialogTitle sx={{ fontSize: 17, fontWeight: 700 }}>
        {result ? t('otp.resultTitle', { n: result.length }) : t('otp.issue')}
      </DialogTitle>
      <DialogContent>
        {result ? (
          <>
            <Box sx={{ bgcolor: ios.fill, borderRadius: '12px', overflow: 'hidden' }}>
              {result.map((item, index) => (
                <Box key={item.count}>
                  {index > 0 && <Divider sx={{ ml: 2 }} />}
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1 }}>
                    <Typography sx={{ fontSize: 13, color: 'text.secondary', flexShrink: 0 }}>#{item.count}</Typography>
                    <Typography sx={{ ...codeSx, flex: 1, minWidth: 0, fontSize: 18, color: 'text.primary' }}>
                      {formatOtp(item.passcode)}
                    </Typography>
                    <CopyButton code={item.passcode} />
                  </Box>
                </Box>
              ))}
            </Box>
            <UsageNotes />
          </>
        ) : (
          <>
            <TextField
              fullWidth
              variant="standard"
              label={t('otp.label')}
              placeholder={t('otp.labelHint')}
              value={label}
              disabled={busy}
              inputProps={{ maxLength: LABEL_MAX }}
              helperText={`${label.length}/${LABEL_MAX}`}
              onChange={(e) => setLabel(e.target.value.slice(0, LABEL_MAX))}
            />
            <TextField
              fullWidth
              variant="standard"
              label={t('otp.count')}
              value={count}
              disabled={busy}
              error={!countValid}
              helperText={t('otp.countHint', { max: COUNT_MAX })}
              inputProps={{ inputMode: 'numeric', maxLength: 2 }}
              onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))}
              sx={{ mt: 2 }}
            />
            <UsageNotes />
          </>
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2, borderRadius: '12px' }}>
            {t(error)}
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        {result ? (
          <>
            <Button onClick={copyAll} startIcon={<ContentCopyIcon fontSize="small" />} sx={{ color: ios.tint }}>
              {t('otp.copyAll')}
            </Button>
            <Button onClick={onClose} sx={{ color: ios.tint, fontWeight: 600 }}>
              {t('otp.done')}
            </Button>
          </>
        ) : (
          <>
            <Button disabled={busy} onClick={onClose} sx={{ color: 'text.secondary' }}>
              {t('otp.cancel')}
            </Button>
            <Button
              disabled={busy || !countValid}
              onClick={issue}
              sx={{ color: ios.tint, fontWeight: 600 }}
              startIcon={busy ? <CircularProgress size={16} sx={{ color: ios.tint }} /> : null}
            >
              {t('otp.generate')}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}

// 一次性按键密码：签发入口和已签发列表。只走云端，不依赖蓝牙或 Hub 连接。
export default function OtpPanel({ deviceUUID, sx }) {
  const { t, i18n } = useTranslation();
  const { gManageAuthData } = useContext(GlobalStateContext);
  const request = useOtpRequest();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [lastKey, setLastKey] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const { getOtps } = gManageAuthData;

  const load = useCallback(
    (from = null) => {
      if (!deviceUUID) return;
      setLoading(true);
      setError(null);
      if (from === null) {
        setItems([]);
        setLastKey(null);
      }
      return request(
        (cb) => getOtps({ deviceUUID, limit: PAGE_SIZE, lastKey: from }, cb),
        (response) => {
          setLoading(false);
          if (response.code !== 200) {
            setError(errorKey(response.code));
            return;
          }
          const page = Array.isArray(response.data?.items) ? response.data.items : [];
          setItems((old) => {
            const merged = from === null ? page : [...old, ...page];
            const seen = new Set();
            return merged
              .filter((item) => !seen.has(item.count) && seen.add(item.count))
              .sort((a, b) => b.count - a.count);
          });
          setLastKey(response.data?.lastKey ?? null);
        }
      );
    },
    [deviceUUID, getOtps, request]
  );

  useEffect(() => load(null), [load]);

  const formatTime = (ts) => (ts ? new Date(Number(ts)).toLocaleString(i18n.language) : '-');

  return (
    <Box sx={sx}>
      <SettingsGroup header={t('otp.title')} footer={t('otp.description')}>
        <ListItemButton onClick={() => setOpen(true)}>
          <ListItemText primary={t('otp.issue')} primaryTypographyProps={{ sx: { color: `${ios.tint} !important` } }} />
        </ListItemButton>
      </SettingsGroup>
      <SettingsGroup header={t('otp.issued')} footer={items.length > 0 ? t('otp.statusNote') : undefined}>
        <List disablePadding>
          {items.map((item) => (
            <Box key={item.count}>
              <ListItem sx={{ gap: 1, alignItems: 'center' }}>
                <ListItemText
                  sx={{ minWidth: 0 }}
                  primary={
                    <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', gap: 1, minWidth: 0 }}>
                      <Box component="span" sx={{ color: ios.secondaryLabel, fontSize: 13, flexShrink: 0 }}>
                        #{item.count}
                      </Box>
                      <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                        {item.label || t('otp.defaultLabel')}
                      </Box>
                    </Box>
                  }
                  secondary={
                    <>
                      <Box
                        component="span"
                        sx={{
                          ...codeSx,
                          display: 'block',
                          fontSize: 15,
                          color: otpStatus(item) === 'unused' ? ios.label : ios.secondaryLabel,
                          textDecoration: otpStatus(item) === 'unused' ? 'none' : 'line-through',
                        }}
                      >
                        {formatOtp(item.passcode)}
                      </Box>
                      <Box component="span" sx={{ display: 'block' }}>
                        {t('otp.issuedAt', { time: formatTime(item.issuedAt) })}
                      </Box>
                      {otpStatus(item) === 'used' && item.usedAt && (
                        <Box component="span" sx={{ display: 'block' }}>
                          {t('otp.usedAt', { time: formatTime(item.usedAt) })}
                        </Box>
                      )}
                      {(otpStatus(item) === 'expired' || otpStatus(item) === 'revoked') && (
                        <Box component="span" sx={{ display: 'block' }}>
                          {t(`otp.reason.${otpStatus(item)}`)}
                        </Box>
                      )}
                    </>
                  }
                  secondaryTypographyProps={{ component: 'div', sx: { fontSize: 13, color: ios.secondaryLabel } }}
                />
                <Typography sx={{ ...statusChipSx, ...statusColors[otpStatus(item)] }}>
                  {t(`otp.status.${otpStatus(item)}`)}
                </Typography>
                {otpStatus(item) === 'unused' && <CopyButton code={item.passcode} />}
              </ListItem>
              <Divider />
            </Box>
          ))}
          {loading && (
            <Box>
              <ListItem sx={{ justifyContent: 'center' }}>
                <CircularProgress size={20} sx={{ color: ios.tint }} />
              </ListItem>
              <Divider />
            </Box>
          )}
          {!loading && error && (
            <Box>
              <ListItemButton onClick={() => load(items.length && lastKey !== null ? lastKey : null)}>
                <ListItemText
                  primary={t(error)}
                  secondary={t('otp.retry')}
                  primaryTypographyProps={{ sx: { color: (theme) => `${theme.palette.error.main} !important` } }}
                  secondaryTypographyProps={{ sx: { color: ios.tint } }}
                />
              </ListItemButton>
              <Divider />
            </Box>
          )}
          {!loading && !error && items.length === 0 && (
            <Box>
              <ListItem>
                <ListItemText
                  primary={t('otp.empty')}
                  primaryTypographyProps={{ sx: { color: `${ios.secondaryLabel} !important` } }}
                />
              </ListItem>
              <Divider />
            </Box>
          )}
          {!loading && !error && lastKey !== null && (
            <Box>
              <ListItemButton onClick={() => load(lastKey)}>
                <ListItemText
                  primary={t('otp.loadMore')}
                  primaryTypographyProps={{ sx: { color: `${ios.tint} !important`, textAlign: 'center' } }}
                />
              </ListItemButton>
              <Divider />
            </Box>
          )}
        </List>
      </SettingsGroup>
      <IssueDialog open={open} deviceUUID={deviceUUID} onClose={() => setOpen(false)} onIssued={() => load(null)} />
    </Box>
  );
}
