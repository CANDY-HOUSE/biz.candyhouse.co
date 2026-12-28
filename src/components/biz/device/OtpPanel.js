import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, ButtonBase, CircularProgress, Collapse, IconButton, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { useCloudChange } from '@/api/useCloudChanges';
import { hairline, ios } from '@/theme/appHomeStyle';
import SettingsGroup from '@/components/SettingsGroup';
import DisclosureChevron from '@/components/DisclosureChevron';
import EditableText from '@/components/EditableText';
import LineIcon from '@/components/LineIcon';
import { failureMessage, failureReason, notifyOperationFailure, withFailureReason } from '@/services/operationFailure';
import { peripheralCapabilities } from '@/services/peripheralSettings';

// 有数字密码的机型就有一次性密码（OTP），不另列一份机型表：跟着 peripheralSettings 的能力表走。
// 一代、二代的 Pro 是同一个固件文件（开机检测到二代硬件后只换广播里的机型号），OTP 都在；
// Face 3 的固件还没有数字键盘和 OTP，界面先放出来，签发的号码设备暂时不认。
export const supportsOtp = (model) => peripheralCapabilities(model).includes('passcode');

/* 复制：前后两张叠着的圆角纸 */
const CopyLineIcon = (props) => (
  <LineIcon {...props}>
    <rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5" />
    <path d="M15.5 5.5v-.25A2.25 2.25 0 0 0 13.25 3h-8A2.25 2.25 0 0 0 3 5.25v8a2.25 2.25 0 0 0 2.25 2.25h.25" />
  </LineIcon>
);

/* 刷新：顺时针的一圈，缺口处带箭头 */
const RefreshLineIcon = (props) => (
  <LineIcon {...props}>
    <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
    <path d="M19.5 3.75V7.5h-3.75" />
  </LineIcon>
);

const iconButtonSx = { flexShrink: 0, color: ios.tint, '&.Mui-disabled': { color: ios.tertiaryLabel } };

const PAGE_SIZE = 50;

// 12 位号码按 4-4-4 分组显示：000157702457 → 0001-5770-2457
export const formatOtp = (passcode) => String(passcode || '').replace(/(\d{4})(?=\d)/g, '$1-');

// 号码旁的状态标签：只标确定知道的两种 —— 已使用、已失效（云端收到开锁历史后才会有）。还能用的不标。
// 后端 getOtps 给出 status：used 已使用；expired 已失效（已有更新的号码被使用，或设备重新注册过）；unused 还能用。
const statusLabel = (item) => (item.status === 'used' || item.status === 'expired' ? item.status : null);
const statusColors = {
  used: { bgcolor: ios.fill, color: ios.secondaryLabel },
  expired: { bgcolor: ios.redFill, color: ios.red },
};
function OtpStatus({ item }) {
  const { t } = useTranslation();
  const label = statusLabel(item);
  if (!label) return null;
  return (
    <Typography
      sx={{
        flexShrink: 0,
        px: 1,
        py: 0.25,
        borderRadius: '8px',
        fontSize: 12,
        whiteSpace: 'nowrap',
        ...statusColors[label],
      }}
    >
      {t(`otp.status.${label}`)}
    </Typography>
  );
}

const errorKey = (code) => {
  if (code === 403) return 'otp.error.forbidden';
  if (code === 404) return 'otp.error.notRegistered';
  if (code === 400) return 'otp.error.invalid';
  if (code === 'timeout') return 'otp.error.timeout';
  if (code === 'offline') return 'appHome.networkError';
  return 'otp.error.failed';
};
/* 签发太频繁（429）：后端给了还要等多少秒（retryAfter）就说出来，不到 1 小时按分钟，否则按小时 */
const rateLimitedText = (t, retryAfter) => {
  if (!(retryAfter > 0)) return t('otp.error.rateLimited');
  const minutes = Math.ceil(retryAfter / 60);
  return minutes < 60
    ? t('otp.error.rateLimitedMinutes', { n: minutes })
    : t('otp.error.rateLimitedHours', { n: Math.ceil(minutes / 60) });
};
/* 提示里带上回包的代码和原因，方便对照后端日志。response：失败的回包 */
const failureText = (t, response) =>
  withFailureReason(
    response.code === 429 ? rateLimitedText(t, response.data?.retryAfter) : t(errorKey(response.code)),
    failureReason(response)
  );

const writeClipboard = async (text) => {
  let refused;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (error) {
      /* 不支持时退回 execCommand */
      refused = error;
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
  if (!ok) throw refused || new Error('copy failed');
};

/* 复制这个号码（按显示的样子，带分隔符） */
function CopyButton({ passcode, size, disabled }) {
  const { t } = useTranslation();
  const { setSnackbarValue } = useContext(GlobalStateContext);
  const notify = (ok, error) =>
    ok
      ? setSnackbarValue({ open: true, msg: t('otp.copied'), severity: 'success' })
      : notifyOperationFailure(
          setSnackbarValue,
          'components/OtpPanel.copy',
          failureMessage(t, error, t('otp.copyFailed'))
        );
  return (
    <IconButton
      size={size}
      disabled={disabled}
      aria-label={t('otp.copy')}
      onClick={() =>
        writeClipboard(formatOtp(passcode))
          .then(() => notify(true))
          .catch((error) => notify(false, error))
      }
      sx={iconButtonSx}
    >
      <CopyLineIcon fontSize={size} />
    </IconButton>
  );
}

const codeSx = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  letterSpacing: '0.04em',
  whiteSpace: 'nowrap',
};

// 发一次请求，组件已换设备时丢弃回包。没有回包由接口层按超时回一条失败（code: timeout），这里不另计时
// 同一筆請求之後可能再收到回包（清單第一頁的雲端推送）：只要這條線上沒有更新的請求，就照樣交給 onDone
const useOtpRequest = () => {
  const token = useRef(0);
  useEffect(() => () => token.current++, []);
  return useCallback((send, onDone) => {
    const mine = ++token.current;
    send((response) => {
      if (mine === token.current) onDone(response);
    });
    return () => {
      if (mine === token.current) token.current++;
    };
  }, []);
};

/* 一个号码的名称那一行：#编号 + 名称（点了改名，可以清空）。没起名时名称处是淡色的「名称」 */
function OtpName({ item, deviceUUID, onRenamed }) {
  const { t } = useTranslation();
  const { gManageAuthData, setSnackbarValue } = useContext(GlobalStateContext);
  const request = useOtpRequest();
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '8px', minWidth: 0 }}>
      <Box component="span" sx={{ flexShrink: 0, fontSize: 13, color: ios.secondaryLabel }}>
        #{item.count}
      </Box>
      <EditableText
        style={{ fontSize: 17, lineHeight: '22px' }}
        initialValue={item.label}
        placeHolder={t('otp.label')}
        title={t('otp.label')}
        allowEmpty
        onSave={(label, done) =>
          request(
            (cb) => gManageAuthData.renameOtp({ deviceUUID, count: item.count, label }, cb),
            (response) => {
              const ok = response.code === 200;
              if (ok) onRenamed(item.count, label);
              else notifyOperationFailure(setSnackbarValue, 'components/OtpPanel.rename', failureText(t, response));
              done(ok);
            }
          )
        }
      />
    </Box>
  );
}

// 一次性按键密码：一张卡片。上面是现在这一个号码（进页面时没有就自动签发第一个），可以改名、复制、刷新；
// 刷新 = 签发下一个，原来那个进入下面的「过去的号码」。号码不会自己变，手动刷新才换。
// 只走云端，不依赖蓝牙或 Hub 连接。
export default function OtpPanel({ deviceUUID, sx }) {
  const { t } = useTranslation();
  const { gManageAuthData, setSnackbarValue } = useContext(GlobalStateContext);
  /* 一条线同一时间只认最后发出的那个请求，前一个的回包会被丢掉。所以取列表、推送触发的重新取列表、签发各用一条：
     不然签发还在等回包时点「加载更多」（或切换语言引起重新取列表），签发的回包被丢掉，刷新按钮就一直转圈。
     「加载更多」也自己一條：第一頁那條線還要一直收雲端推來的新第一頁，不能被它頂掉。 */
  const request = useOtpRequest();
  const moreRequest = useOtpRequest();
  const quietRequest = useOtpRequest();
  const issueRequest = useOtpRequest();
  const [items, setItems] = useState([]);
  const [lastKey, setLastKey] = useState(null);
  const [loading, setLoading] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const [error, setError] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const renamed = useCallback(
    (count, label) => setItems((old) => old.map((item) => (item.count === count ? { ...item, label } : item))),
    []
  );
  const { getOtps, issueOtp } = gManageAuthData;

  /* 失败一律弹提示（带代码）；一个号码都还没有时，卡片里留一行「点按重试」 */
  const fail = useCallback(
    (scope, response) => {
      notifyOperationFailure(setSnackbarValue, `components/OtpPanel.${scope}`, failureText(t, response));
      setError(true);
    },
    [setSnackbarValue, t]
  );

  const issue = useCallback(() => {
    if (!deviceUUID) return undefined;
    setIssuing(true);
    setError(false);
    /* 新号码先叫这个默认名（按签发时的界面语言），之后可以改 */
    const label = t('otp.defaultLabel');
    return issueRequest(
      (cb) => issueOtp({ deviceUUID, label }, cb),
      (response) => {
        setIssuing(false);
        const item = Array.isArray(response.data?.items) ? response.data.items[0] : null;
        if (response.code === 200 && item) {
          setItems((old) => [{ ...item, label, status: 'unused' }, ...old.filter((it) => it.count !== item.count)]);
          return;
        }
        fail('issue', response.code === 200 ? { ...response, message: 'no passcode in reply' } : response);
      }
    );
  }, [deviceUUID, fail, issueOtp, issueRequest, t]);

  /* 进页面时一个都没有：自动签发第一个。每台设备只自动一次，失败了由用户点重试 */
  const autoIssued = useRef(null);
  const stopMore = useRef(null);
  /* quiet：服务端推来「有变化」时的重新取列表，不清空、不转圈，取到了直接换上 */
  /* 雲端直接推來的新第一頁（response.liveRequest 有值）也一樣直接換上；兩種都到時內容相同，換兩次畫面不變 */
  const load = useCallback(
    (from = null, quiet = false) => {
      if (!deviceUUID) return undefined;
      if (!quiet) {
        setLoading(true);
        setError(false);
        if (from === null) {
          setItems([]);
          setLastKey(null);
        }
      }
      const stop = (quiet ? quietRequest : from === null ? request : moreRequest)(
        (cb) => getOtps({ deviceUUID, limit: PAGE_SIZE, lastKey: from }, cb),
        (response) => {
          if (!quiet && !response.liveRequest) setLoading(false);
          if (response.code !== 200) {
            if (!quiet) fail('load', response);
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
          if (from === null && page.length === 0 && autoIssued.current !== deviceUUID) {
            autoIssued.current = deviceUUID;
            issue();
          }
        }
      );
      if (from !== null) stopMore.current = stop;
      return stop;
    },
    [deviceUUID, fail, getOtps, issue, moreRequest, quietRequest, request]
  );

  /* 換了裝置：上一台還在路上的「加載更多」也作廢，不然它的回包會接到新裝置的清單後面 */
  useEffect(() => {
    const stop = load(null);
    return () => {
      stop?.();
      stopMore.current?.();
    };
  }, [load]);

  /* 状态同步：号码被用掉、别处签发了新号码（含第三方 WebAPI）、改名、设备重新注册，云端都会通知 */
  useCloudChange('otp', deviceUUID, () => load(null, true));

  const [current, ...past] = items;
  const busy = loading || issuing;
  /* 现在这一个号码已经用掉或失效：号码不会自己换，所以把它画成不能用的样子、不让复制，并提示换一个 */
  const currentSpent = !!current && statusLabel(current) !== null;
  return (
    <Box sx={sx}>
      {/* 卡片下面的说明：平时讲使用顺序（键盘只认比已用过的更新的号码）；现在这个号码不能用了就改成提示换号 */}
      <SettingsGroup header={t('otp.title')} footer={t(currentSpent ? 'otp.currentSpent' : 'otp.orderHint')}>
        {/* 现在这一个号码 */}
        <Box
          sx={{ display: 'flex', alignItems: 'center', gap: '4px', minHeight: 76, pl: '16px', pr: '8px', py: '10px' }}
        >
          {current ? (
            <>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <OtpName item={current} deviceUUID={deviceUUID} onRenamed={renamed} />
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', mt: '2px' }}>
                  <Typography
                    sx={{
                      ...codeSx,
                      fontSize: 'min(22px, 5.6vw)',
                      fontWeight: 600,
                      color: currentSpent ? ios.secondaryLabel : ios.label,
                      textDecoration: currentSpent ? 'line-through' : 'none',
                    }}
                  >
                    {formatOtp(current.passcode)}
                  </Typography>
                  <OtpStatus item={current} />
                </Box>
              </Box>
              <CopyButton passcode={current.passcode} disabled={currentSpent} />
              <IconButton aria-label={t('otp.refresh')} disabled={busy} onClick={issue} sx={iconButtonSx}>
                {issuing ? <CircularProgress size={22} color="inherit" /> : <RefreshLineIcon />}
              </IconButton>
            </>
          ) : error ? (
            <ButtonBase
              onClick={() => load(null)}
              sx={{ flex: 1, justifyContent: 'flex-start', fontSize: 17, color: ios.tint }}
            >
              {t('bizui.common.retry')}
            </ButtonBase>
          ) : (
            <CircularProgress size={22} sx={{ mx: 'auto' }} />
          )}
        </Box>
        {/* 过去的号码：点开在卡片里往下展开 */}
        {past.length > 0 && (
          <>
            <ButtonBase
              onClick={() => setPastOpen(!pastOpen)}
              aria-expanded={pastOpen}
              sx={{
                width: '100%',
                minHeight: 48,
                px: '16px',
                gap: '8px',
                justifyContent: 'flex-start',
                borderTop: hairline,
                fontSize: 17,
                color: ios.label,
                '&:active': { bgcolor: ios.pressed },
              }}
            >
              <Box component="span" sx={{ flex: 1, textAlign: 'left' }}>
                {t('otp.past')}
              </Box>
              <Box component="span" sx={{ color: ios.secondaryLabel }}>
                {past.length}
                {lastKey !== null && '+'}
              </Box>
              <DisclosureChevron open={pastOpen} sx={{ mr: '-6px' }} />
            </ButtonBase>
            <Collapse in={pastOpen} unmountOnExit>
              {past.map((item) => (
                <Box
                  key={item.count}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    px: '16px',
                    py: '10px',
                    borderTop: hairline,
                  }}
                >
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <OtpName item={item} deviceUUID={deviceUUID} onRenamed={renamed} />
                    <Typography sx={{ ...codeSx, fontSize: 15, color: ios.label }}>
                      {formatOtp(item.passcode)}
                    </Typography>
                  </Box>
                  <OtpStatus item={item} />
                  <CopyButton passcode={item.passcode} size="small" />
                </Box>
              ))}
              {lastKey !== null && (
                <ButtonBase
                  disabled={loading}
                  onClick={() => load(lastKey)}
                  sx={{ width: '100%', minHeight: 48, borderTop: hairline, fontSize: 17, color: ios.tint }}
                >
                  {loading ? <CircularProgress size={20} color="inherit" /> : t('otp.loadMore')}
                </ButtonBase>
              )}
            </Collapse>
          </>
        )}
      </SettingsGroup>
    </Box>
  );
}
