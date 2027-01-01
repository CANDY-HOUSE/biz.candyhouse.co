import { useEffect, useRef } from 'react';
import { Box, ButtonBase, CircularProgress } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { rankingOf } from '@/api/useWorldMap';
import { FailureRetry } from '@/components/deferredComponent';
import { COLORS, methodLabel } from '@/components/HistoryStatsChart';
import Segmented from '@/components/Segmented';
import { deviceModelDisplayName } from '@/constants/sesameDeviceModel';
import { ios } from '@/theme/appHomeStyle';
import { formatMonthDayTime, formatNumericDate } from '@/utils/dateTime';

// 鑰匙的三種等級（オーナー、マネージャー、ゲスト），橫條照這個順序疊
const LEVELS = ['owner', 'manager', 'guest'];
// 看法分兩組：owned 是誰有幾台（鑰匙表），used 是誰用得多（最近幾天的履歷）。每一組的第一種是換到那一組時先看的
const GROUPS = {
  owned: ['users', 'devices', 'spread', 'models'],
  used: ['usedUsers', 'usedDevices', 'hours', 'methods'],
};

/* 一列橫條：上面是名稱和合計，下面的橫條長度是合計佔最大那一列的比例，parts 有好幾個數時各一種顏色疊起來。
   rows: [{ key, label, note?, parts: [數, …], onClick? }]，count(合計) 把合計寫成文字 */
function Bars({ rows, count }) {
  const total = ({ parts }) => parts.reduce((sum, part) => sum + part, 0);
  const most = Math.max(1, ...rows.map(total));
  return rows.map((row) => (
    <ButtonBase
      key={row.key}
      disabled={!row.onClick}
      onClick={row.onClick}
      sx={{ display: 'block', width: '100%', py: '6px', px: '4px', borderRadius: '8px', textAlign: 'left' }}
    >
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '8px', fontSize: 14, color: ios.label }}>
        <Box sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {row.label}
          {row.note && (
            <Box component="span" sx={{ ml: '6px', fontSize: 12, color: ios.secondaryLabel }}>
              {row.note}
            </Box>
          )}
        </Box>
        <Box sx={{ flexShrink: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{count(total(row))}</Box>
      </Box>
      <Box sx={{ display: 'flex', height: 6, mt: '4px', width: `${(total(row) / most) * 100}%`, minWidth: 2 }}>
        {row.parts.map((part, index) => (
          <Box
            key={index}
            sx={{ flexGrow: part, bgcolor: COLORS[index], '&:first-of-type': { borderRadius: '3px 0 0 3px' } }}
          />
        ))}
      </Box>
    </ButtonBase>
  ));
}

/* 世界地圖的「分析」（天眼視角，客服專用）。誰有幾台：誰有幾台、一台裝置有幾把鑰匙的排名，一個人有幾台的分布，各型號的台數；
   誰用得多（stats.operations，最近幾天）：オーナー名下的裝置被操作幾次、哪台被操作幾次的排名，日本時間 24 小時各幾次，各種操作方法幾次。
   數是雲端每小時數好的（api/useWorldMap 的 useWorldMapStats，由頁面問好交進來：stats、failed、retry、loadMore），這裡只畫。view / onView：看哪一種，由頁面記著。
   onPick(query)：點了排名上的一個人或一台裝置，query 交給卡片的查詢（useWorldMapDevices），地圖移到那些裝置。 */
export default function WorldMapStats({ stats, failed, retry, loadMore, view, onView, onPick }) {
  const { t } = useTranslation();
  // 排名還有下一頁時，清單最後的哨兵捲進畫面就往下讀一頁（與履歷清單相同的做法）
  const more = stats && stats.ranked?.[view] > rankingOf(stats, view)?.length;
  const sentinel = useRef(null);
  useEffect(() => {
    if (!more || !sentinel.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && loadMore(view));
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [more, view, loadMore]);
  if (failed) return <FailureRetry error={failed} onRetry={retry} />;
  if (!stats)
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
        <CircularProgress size={22} />
      </Box>
    );
  const text = (key, options) => t(`cs.worldMap.stats.${key}`, options);
  const devicesCount = (value) => text('devicesCount', { value: value.toLocaleString() });
  const peopleCount = (value) => text('peopleCount', { value: value.toLocaleString() });
  const timesCount = (value) => text('timesCount', { value: value.toLocaleString() });
  const used = stats.operations;
  // 排名上的一個人、一台裝置各是一列（兩組的排名共用）
  const userRows = (users) =>
    users.map(({ subUUID, name, email, keys }) => ({
      key: subUUID,
      label: name || email || subUUID,
      note: name && email,
      parts: keys,
      onClick: () => onPick({ keyword: subUUID }),
    }));
  const deviceRows = (devices) =>
    devices.map(({ deviceID, deviceName, deviceModel, keys }) => ({
      key: deviceID,
      label: deviceName || deviceID,
      note: deviceModel && deviceModelDisplayName(deviceModel),
      parts: keys,
      onClick: () => onPick({ deviceIDs: [deviceID] }),
    }));
  const views = {
    users: { count: devicesCount, rows: userRows(stats.users) },
    devices: { count: peopleCount, rows: deviceRows(stats.devices) },
    spread: {
      count: peopleCount,
      rows: stats.buckets.map(([low, high, people]) => ({
        key: low,
        label: text(high === null ? 'orMore' : low === high ? 'exact' : 'range', { low, high }),
        parts: [people],
      })),
    },
    models: {
      count: devicesCount,
      rows: stats.models.map(([model, devices]) => ({
        key: model,
        label: deviceModelDisplayName(model),
        parts: [devices],
      })),
    },
    usedUsers: { count: timesCount, rows: userRows(used.users) },
    usedDevices: { count: timesCount, rows: deviceRows(used.devices) },
    hours: {
      count: timesCount,
      rows: used.hours.map((times, hour) => ({ key: hour, label: text('hour', { hour }), parts: [times] })),
    },
    methods: {
      count: timesCount,
      rows: used.methods.map(([method, times]) => ({ key: method, label: methodLabel(t, method), parts: [times] })),
    },
  };
  const group = Object.keys(GROUPS).find((name) => GROUPS[name].includes(view));
  const leveled = view === 'users' || view === 'devices';
  return (
    <>
      <Box sx={{ fontSize: 12, color: ios.secondaryLabel, px: '4px', pb: '8px' }}>
        {group === 'owned'
          ? text('summary', {
              users: stats.totals.users.toLocaleString(),
              devices: stats.totals.devices.toLocaleString(),
              at: formatMonthDayTime(stats.at),
            })
          : text('usedSummary', {
              total: used.total.toLocaleString(),
              from: used.from && formatNumericDate(used.from),
              to: used.to && formatNumericDate(used.to),
            })}
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <Segmented
          fill
          value={group}
          options={Object.keys(GROUPS).map((value) => ({ value, label: text(value) }))}
          onChange={(name) => onView(GROUPS[name][0])}
        />
        <Segmented
          fill
          value={view}
          options={GROUPS[group].map((value) => ({ value, label: text(value) }))}
          onChange={onView}
        />
      </Box>
      <Box
        sx={{
          display: 'flex',
          gap: '12px',
          minHeight: 28,
          alignItems: 'center',
          px: '4px',
          fontSize: 12,
          color: ios.secondaryLabel,
        }}
      >
        {leveled &&
          LEVELS.map((level, index) => (
            <Box key={level} sx={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: COLORS[index] }} />
              {t(`deviceMember.role.${level}`)}
            </Box>
          ))}
      </Box>
      <Bars {...views[view]} />
      {more && (
        <Box ref={sentinel} sx={{ display: 'flex', justifyContent: 'center', py: '8px' }}>
          <CircularProgress size={18} />
        </Box>
      )}
    </>
  );
}
