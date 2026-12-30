import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, ButtonBase, CircularProgress, Typography } from '@mui/material';
import DirectionsWalkRoundedIcon from '@mui/icons-material/DirectionsWalkRounded';
import NotificationsActiveRoundedIcon from '@mui/icons-material/NotificationsActiveRounded';
import KeyRoundedIcon from '@mui/icons-material/KeyRounded';
import VideocamRoundedIcon from '@mui/icons-material/VideocamRounded';
import { useTranslation } from 'react-i18next';
import { ReactComponent as VisionIcon } from '@assets/svg/vision.svg';
import { ios } from '@/theme/appHomeStyle';
import { useFailureToast } from '@/hooks/useFailureToast';
import { failureReason } from '@/services/operationFailure';

export const recordingTime = (item) => Number(item.startTs) * 1000;

/**
 * 卡片上方的首帧缩略图（16:9），宽度跟着卡片。云端有图才给地址（thumbnail），没有为 null。
 * 底下始终铺着占位（与画面框空闲时同样的深底 + 淡 Vision logo），有图时图盖在上面；
 * 地址加载失败（过期、还没生成）就把图藏起来露出占位 —— 直接改 DOM，不为它挂 state、不重渲。
 * 调用方用 key={地址} 挂它：换了地址就是新元素，之前的失败不沿用。
 */
const RecordingThumb = ({ src }) => (
  <Box
    sx={{
      position: 'relative',
      width: '100%',
      aspectRatio: '16 / 9',
      borderRadius: '10px',
      overflow: 'hidden',
      bgcolor: '#2A2A2E',
      color: 'rgba(255,255,255,0.28)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    <VisionIcon width={26} height={26} aria-hidden="true" />
    {src && (
      <Box
        component="img"
        src={src}
        alt=""
        loading="lazy"
        onError={(event) => {
          event.currentTarget.style.display = 'none';
        }}
        sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
      />
    )}
  </Box>
);

/** 触发原因 -> 缩略图右下角的小图标。云端 reason：presence / doorbell / credential，其余归为通用录像。 */
const REASON_ICONS = {
  presence: DirectionsWalkRoundedIcon,
  sensor: DirectionsWalkRoundedIcon,
  doorbell: NotificationsActiveRoundedIcon,
  bell: NotificationsActiveRoundedIcon,
  credential: KeyRoundedIcon,
  nfc: KeyRoundedIcon,
  finger: KeyRoundedIcon,
  ai: KeyRoundedIcon,
};

/** 本地日期作分组键（YYYY-M-D） */
const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

/** 失败的回包 -> 文案键。列表和播放（详情页）共用。 */
export const recordingErrorKey = (response, playing = false) => {
  const message = response?.message;
  if (response?.local) return 'appHome.networkError';
  if (message === 'not_bound') return 'face3.errNotBound';
  if (message === 'not_authenticated') return 'face3.recordings.loginRequired';
  if (message === 'timeout') return 'face3.errTimeout';
  if (message === 'not_found') return 'face3.recordings.notFound';
  return playing ? 'face3.recordings.playError' : 'face3.recordings.listError';
};

/**
 * 详情页的「事件录像」：一条横向滚动的录像带，小标题压在它左上角、与日期同一行（时间轴：左边旧、右边新，紧贴在画面下面）。
 * 最新的在最右边，一打开就停在那里；往左是更早的，按日期分段（今天 / 昨天 / 日期），日期标在每段上方、
 * 滚动时跟着这一段走；滚到最左自动取更早的一页。
 * 排法用 row-reverse：数据本来就是从新到旧，倒着排就是最新在右，而且滚动的起点在右边 ——
 * 不用算初始位置，左边接上更早的录像时眼前的画面也不会跳。
 *
 * 卡片：上面是首帧缩略图（没有图显示占位，右下角是触发原因的小图标），下面两行 —— 触发原因
 * （门铃 / 有人经过 / 凭证开锁）、时间 · 时长；正在播的那张主题色描边。
 *
 * 播放不在这里：点一张只回调 onSelect，详情页在画面框里播放，并把正在播的 recId 传回 selectedRecId。
 * removedRecIds：详情页刚删掉的录像，直接从列表里隐去，不重新拉列表。
 * listRecordings：取更早一页的函数；watchRecordings：最新一页的常驻读取（useFace3 的 watchFace3）。都由详情页从 Face3 环境传进来，本组件不订阅任何 context。
 */
export default function Face3EventRecordings({
  device,
  listRecordings,
  watchRecordings,
  selectedRecId,
  onSelect,
  removedRecIds,
}) {
  const { t, i18n } = useTranslation();
  /* 列表显示用的状态一起变，放一个 state：items 录像；next 下一页的游标；loading 正在取；error 失败的文案键 */
  const [list, setList] = useState({ items: [], next: null, loading: false, error: '' });
  const { items, next, loading, error: listError } = list;
  /* 请求过程（不参与渲染）：generation 作废旧请求；busy 正在取；abort；failedBefore 失败那页的游标（重试用） */
  const requestRef = useRef({ generation: 0, busy: false, abort: null, failedBefore: null });
  const deviceId = device.deviceUUID;

  const failed = (response) =>
    setList((current) => ({
      ...current,
      loading: false,
      error: recordingErrorKey(response),
      reason: failureReason(response),
    }));
  const shown = (before, response) =>
    setList((current) => {
      const rows = before ? [...current.items, ...(response.data?.items || [])] : response.data?.items || [];
      return {
        items: [...new Map(rows.map((row) => [row.recId, row])).values()],
        next: response.data?.next || null,
        loading: false,
        error: '',
      };
    });

  /* 更早的一页（翻页）：问一次 */
  const load = useCallback(
    async (before) => {
      const request = requestRef.current;
      if (request.busy) return;
      request.busy = true;
      const generation = ++request.generation;
      request.failedBefore = before;
      setList((current) => ({ ...current, loading: true, error: '' }));
      request.abort = new AbortController();
      const response = await listRecordings(deviceId, { before, limit: 30, signal: request.abort.signal });
      if (generation !== request.generation) return;
      request.busy = false;
      if (response.success) shown(before, response);
      else failed(response);
    },
    [deviceId, listRecordings]
  );

  /* 最新的一页是常驻读取：别的画面删了这台的录像、或有了新录像，云端把新的一页推过来，列表从它重新开始（在路上的翻页作废）。
     已经有列表之后的失败（换了连线重读没成）照旧显示、不提示。attempt：没读到时点重试，重新挂一次 */
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = requestRef.current;
    let loaded = false;
    request.failedBefore = null;
    setList((current) => ({ ...current, loading: true, error: '' }));
    const release = watchRecordings('eventRecList', deviceId, { limit: 30 }, (response) => {
      if (!response.success) {
        if (!loaded) failed(response);
        return;
      }
      loaded = true;
      request.generation++;
      request.busy = false;
      request.abort?.abort();
      shown(null, response);
    });
    return () => {
      release();
      request.generation++;
      request.busy = false;
      request.abort?.abort();
    };
  }, [deviceId, watchRecordings, attempt]);
  const retry = () => {
    const { failedBefore } = requestRef.current;
    if (failedBefore) load(failedBefore);
    else setAttempt((n) => n + 1);
  };

  const clock = (item) =>
    new Date(recordingTime(item)).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' });
  const meta = (item) =>
    [
      clock(item),
      t('face3.recordings.duration', { seconds: Math.round(Number(item.durationMs) / 1000) }),
      ...(item.hasAudio ? [] : [t('face3.recordings.noAudio')]),
    ].join(' · ');
  const reasonLabel = (item) =>
    t(`face3.recordings.reason.${item.reason}`, { defaultValue: t('face3.recordings.reason.event') });
  const dayLabel = (ms) => {
    const key = dayKey(ms);
    if (key === dayKey(Date.now())) return t('face3.recordings.today');
    if (key === dayKey(Date.now() - 86400_000)) return t('face3.recordings.yesterday');
    return new Date(ms).toLocaleDateString(i18n.language, { month: 'numeric', day: 'numeric', weekday: 'short' });
  };
  /* 列表本来就是从新到旧，按相邻同日分组即可 */
  const groups = [];
  items.forEach((item) => {
    if (removedRecIds?.has(item.recId)) return;
    const key = dayKey(recordingTime(item));
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, label: dayLabel(recordingTime(item)), items: [item] });
  });
  const titleId = `face3-recordings-${deviceId}`;

  const stripRef = useRef(null);
  const moreRef = useRef(null);
  /* 鼠标滚轮只有上下：在录像带上把它当左右滚（触控板、手指本来就能横着滑），往下滚 = 往左看更早的。
     滚到头了就放手，让外面的页面接着滚。row-reverse 下 scrollLeft 最右是 0，往左是负数。
     要拦默认行为，所以用原生监听（React 的 onWheel 是 passive 的，拦不了） */
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return undefined;
    const onWheel = (event) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const oldest = el.clientWidth - el.scrollWidth;
      if ((event.deltaY < 0 && el.scrollLeft >= 0) || (event.deltaY > 0 && el.scrollLeft <= oldest + 1)) return;
      event.preventDefault();
      el.scrollLeft -= event.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  /* 最左边的哨兵进入录像带的可见范围就取更早的一页 */
  useEffect(() => {
    const strip = stripRef.current;
    const more = moreRef.current;
    if (!strip || !more || !next || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && load(next), {
      root: strip,
      rootMargin: '0px 0px 0px 200px',
    });
    observer.observe(more);
    return () => observer.disconnect();
  }, [next, load]);

  useFailureToast(
    listError && list.reason,
    'components/Face3EventRecordings.list',
    listError ? t(listError) : undefined
  );

  return (
    <Box component="section" aria-labelledby={titleId}>
      {listError && <Button onClick={retry}>{t('bizui.common.retry')}</Button>}

      <Box sx={{ position: 'relative' }}>
        {/* 小标题不单独占一行：压在录像带左上角，与日期同一行。带底色，日期滚到它下面时被它盖住 */}
        <Typography
          id={titleId}
          component="h2"
          sx={{
            position: 'absolute',
            top: 0,
            left: 0,
            zIndex: 1,
            pl: { xs: 2, md: '4px' },
            pr: '10px',
            fontSize: 13,
            fontWeight: 500,
            lineHeight: '20px',
            color: ios.secondaryLabel,
            bgcolor: 'var(--page-surface)',
          }}
        >
          {t('face3.recordings.title')}
        </Typography>

        <Box
          ref={stripRef}
          sx={{
            display: 'flex',
            flexDirection: 'row-reverse',
            gap: '16px',
            overflowX: 'auto',
            overscrollBehaviorX: 'contain',
            scrollbarWidth: 'none',
            '&::-webkit-scrollbar': { display: 'none' },
            px: { xs: 2, md: '4px' },
            pb: '4px',
            /* 还在取第一页、或一条都没有时也占着一张卡片的高度：录像取回来时上面的画面框不跟着变矮 */
            minHeight: 164,
          }}
        >
          {groups.map((group) => (
            <Box key={group.key} component="section" sx={{ flexShrink: 0 }}>
              {/* 日期贴着右边跟着这一段走：这一段还没滚完，日期就一直看得见 */}
              <Typography
                sx={{
                  position: 'sticky',
                  right: 0,
                  width: 'max-content',
                  ml: 'auto',
                  mb: '6px',
                  fontSize: 13,
                  fontWeight: 500,
                  lineHeight: '20px',
                  color: ios.secondaryLabel,
                }}
              >
                {group.label}
              </Typography>
              <Box sx={{ display: 'flex', flexDirection: 'row-reverse', gap: '10px' }}>
                {group.items.map((item) => {
                  const selected = item.recId === selectedRecId;
                  const ReasonIcon = REASON_ICONS[item.reason] || VideocamRoundedIcon;
                  return (
                    <ButtonBase
                      key={item.recId}
                      aria-current={selected || undefined}
                      onClick={() => onSelect(item)}
                      sx={{
                        display: 'block',
                        flexShrink: 0,
                        width: 156,
                        textAlign: 'left',
                        borderRadius: '12px',
                      }}
                    >
                      <Box
                        sx={{
                          position: 'relative',
                          borderRadius: '12px',
                          border: 2,
                          /* 正在播的这张主题色描边，其余描边透明以免选中时跳动 */
                          borderColor: selected ? 'primary.main' : 'transparent',
                        }}
                      >
                        {/* 换了地址（重新拉列表）就重新加载，之前的失败不沿用 */}
                        <RecordingThumb key={item.thumbnail || 'none'} src={item.thumbnail} />
                        <Box
                          sx={{
                            position: 'absolute',
                            right: 6,
                            bottom: 6,
                            width: 22,
                            height: 22,
                            borderRadius: '50%',
                            bgcolor: 'rgba(0,0,0,0.45)',
                            color: '#FFFFFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <ReasonIcon sx={{ fontSize: 14 }} />
                        </Box>
                      </Box>
                      <Typography
                        noWrap
                        sx={{ px: '4px', mt: '4px', fontSize: 13, fontWeight: 600, color: 'text.primary' }}
                      >
                        {reasonLabel(item)}
                      </Typography>
                      <Typography
                        noWrap
                        sx={{ px: '4px', fontSize: 12, color: ios.secondaryLabel, fontVariantNumeric: 'tabular-nums' }}
                      >
                        {meta(item)}
                      </Typography>
                    </ButtonBase>
                  );
                })}
              </Box>
            </Box>
          ))}

          {!loading && !listError && groups.length === 0 && !next && (
            <Typography sx={{ py: 3, flex: 1, textAlign: 'center' }} color="text.secondary">
              {t('bizui.table.empty')}
            </Typography>
          )}
          {/* 最左边：正在取更早的一页时转圈；否则是一个看不见的哨兵，滚到它就取 */}
          <Box ref={moreRef} sx={{ flexShrink: 0, width: loading ? 48 : 1, display: 'flex', alignItems: 'center' }}>
            {loading && <CircularProgress aria-label={t('face3.recordings.loading')} />}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
