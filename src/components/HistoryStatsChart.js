import React, { memo, useMemo, useRef, useState } from 'react';
import { Box } from '@mui/material';
import { LoadingButton } from '@mui/lab';
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Brush } from 'recharts';
import { useTranslation } from 'react-i18next';
import { useLongPress } from '@/hooks/useLongPress';
import RechartsStyle from '@/components/RechartsStyle';
import Segmented from '@/components/Segmented';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import { CmHistoryExt } from '@/components/biz/device/CmHistoryExt';
import { formatNumericDate, formatWeekdayDate } from '@/utils/dateTime';
import { DeferredLoading, FailureRetry } from '@/components/deferredComponent';
import { ios, hairline } from '@/theme/appHomeStyle';

// 圖例第幾個就用第幾個顏色（第一個是品牌色），「其他」固定灰色
// 各序列的顏色（世界地圖的分析 components/WorldMapStats 也用這一組）
export const COLORS = [
  ios.tint,
  '#F2A33A',
  '#5B8DEF',
  '#E5646E',
  '#8E6FD8',
  '#5FBF6B',
  '#D98AC0',
  '#B59A5B',
  '#8ED8DA',
];
const LEGEND_HEIGHT = 28;
const CHART_HEIGHT = 200;
const BRUSH_HEIGHT = 30;

// 看什麼：每一格（某一天的某個 key）拿哪個數、怎麼畫、怎麼寫成文字。格是雲端算好的（getStats 的 by）
const clock = (minutes) => `${Math.floor(minutes / 60)}:${String(Math.floor(minutes % 60)).padStart(2, '0')}`;
// 時刻畫成「當天 0 點起的分鐘數」：每天的同一個鐘點在同一個高度。格裡的時刻是秒，沒有是 null
const minuteOfDay = (seconds) => (seconds === null ? undefined : seconds / 60);
const duration = (hours) => {
  const minutes = Math.round(hours * 60);
  if (minutes < 1) return `${Math.round(hours * 3600)}s`;
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`;
};
const add = (a, b) => a + b;
/* value(格)：畫的數，沒有是 undefined；fold：幾個 key 併成「其他」時怎麼合（沒有 fold 的不併，不畫「其他」）；
   line(by)：畫成折線（時刻疊起來沒有意義；台數依人或方式分時，同一台會算在好幾個 key 上，疊起來、加起來都不對）；
   text：數寫成文字；decimals：軸的刻度可以有小數；rank：哪幾個 key 各有一種顏色，照名單的哪一欄由多到少排（沒寫是次數 total） */
const METRICS = {
  count: { value: (cell) => cell.count || undefined, fold: add, text: String },
  firstUnlock: { value: (cell) => minuteOfDay(cell.firstUnlock), fold: Math.min, line: () => true, text: clock },
  last: { value: (cell) => minuteOfDay(cell.last), fold: Math.max, line: () => true, text: clock },
  open: {
    value: (cell) => (cell.open ? cell.open / 3600 : undefined),
    fold: add,
    text: duration,
    decimals: true,
    rank: 'open',
  },
  doors: {
    value: (cell) => cell.doors || undefined,
    fold: (by) => (by === 'door' ? add : undefined),
    line: (by) => by === 'person' || by === 'method',
    text: String,
  },
};
// 依什麼分 → 雲端回的全部 key 放在 stats 的哪一欄
const LISTS = { door: 'devices', person: 'people', method: 'methods' };
// 連線方式的名稱：各語言相同的專有名詞直接寫，其餘走翻譯
const METHOD_LABELS = { bluetooth: 'Bluetooth', wifi: 'Wi-Fi', web: 'Web' };
// 操作方法（雲端給的 key）的名稱。世界地圖的分析 components/WorldMapStats 也用
export const methodLabel = (t, key) => METHOD_LABELS[key] ?? t(`bizui.history.method.${key}`);

const tooltip =
  (text) =>
  ({ active, payload, label }) =>
    active && payload?.length ? (
      <Box
        sx={{
          bgcolor: ios.card,
          color: ios.label,
          px: '12px',
          py: '8px',
          border: hairline,
          borderRadius: '12px',
          fontSize: 12,
          lineHeight: 1.5,
          boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
        }}
      >
        <Box sx={{ color: ios.secondaryLabel }}>{label}</Box>
        {payload
          .filter((entry) => entry.value !== undefined && entry.value !== null)
          .map((entry, index) => (
            <Box key={index} sx={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
              <Box sx={{ flexShrink: 0, width: 8, height: 8, borderRadius: '50%', bgcolor: entry.color }} />
              {`${entry.name}: ${text(entry.value)}`}
            </Box>
          ))}
      </Box>
    ) : null;

/* 一張圖：一天一格。metric 是看什麼（METRICS 的 key），by 是依什麼分（'door'、'person'、'method'）。
   次數、時間長度、台數是疊起來的長條；時刻是折線。stats 還沒到時圖的位置是現成零件：問不到（failed）→ FailureRetry，還沒答 → DeferredLoading。下面的滑桿決定看哪幾天。 */
const DayChart = memo(function DayChart({ stats, failed, onRetry, metric, by, deviceNames, onDayClick }) {
  const { t } = useTranslation();
  // 長按圖上的某一天 → 從底部滑出選單（ActionMenu），選了「看這一天的履歷」才叫 onDayClick。點一下只看數字（提示框），不跳走。
  // hovered：指標（手指）正指著哪一天，圖自己算好的
  const hovered = useRef();
  const [asking, setAsking] = useState(null);
  const point = (state) => {
    hovered.current = state?.activeLabel;
  };
  const { value, text, decimals } = METRICS[metric];
  const line = Boolean(METRICS[metric].line?.(by));
  // 時刻：時鐘上的分鐘數（軸的刻度落在整點）
  const timed = text === clock;
  const fold = metric === 'doors' ? METRICS.doors.fold(by) : METRICS[metric].fold;
  // 滑桿選的範圍：換「看什麼」「依什麼分」時留著；天數變了（往前讀了）才回到全部
  const [range, setRange] = useState();

  const series = useMemo(() => {
    const label = (entry) => {
      if (entry.key === 'others') return t('bizui.history.others');
      if (by === 'door') return deviceNames.get(entry.key) ?? entry.key;
      if (by === 'method') return methodLabel(t, entry.key);
      return entry.name ?? ((entry.type !== null && CmHistoryExt.ManualContent({ type: entry.type })) || entry.key);
    };
    // 看的那個數最多的幾個各一種顏色，其餘合成「其他」。同數時照 key 排：每讀一段，顏色不會無故對調
    const rank = METRICS[metric].rank ?? 'total';
    const all = [...(stats?.[LISTS[by]] ?? [])].sort((a, b) => b[rank] - a[rank] || (a.key < b.key ? -1 : 1));
    const top = all.slice(0, COLORS.length);
    const shown = all.length > COLORS.length && fold ? [...top, { key: 'others' }] : top;
    return shown.map((entry, index) => ({
      key: entry.key,
      label: label(entry),
      color: entry.key === 'others' ? ios.tertiaryLabel : COLORS[index],
    }));
  }, [stats, metric, by, fold, deviceNames, t]);

  // 一天裡不在圖例上的 key 併進「其他」
  const rows = useMemo(() => {
    const shown = new Set(series.map((one) => one.key));
    return (stats?.days ?? []).map((day) => {
      const values = {};
      Object.entries(day.by[by]).forEach(([key, cell]) => {
        const at = shown.has(key) ? key : 'others';
        const one = cell && shown.has(at) ? value(cell) : undefined;
        if (one !== undefined) values[at] = values[at] === undefined ? one : fold(values[at], one);
      });
      return { ...day, label: formatNumericDate(day.from), values };
    });
  }, [stats, by, series, value, fold]);
  const longPress = useLongPress(() => setAsking(rows.find((row) => row.label === hovered.current) ?? null));
  // 時刻的軸：刻度落在整點，最多六格
  const hours = useMemo(() => {
    const all = rows.flatMap((row) => Object.values(row.values));
    if (!timed || !all.length) return undefined;
    const low = Math.floor(Math.min(...all) / 60);
    const high = Math.max(low + 1, Math.ceil(Math.max(...all) / 60));
    const first = (size) => Math.floor(low / size) * size;
    const step = [1, 2, 3, 4, 6, 12, 24].find((size) => Math.ceil((high - first(size)) / size) <= 5);
    return Array.from(
      { length: Math.ceil((high - first(step)) / step) + 1 },
      (_, index) => (first(step) + index * step) * 60
    );
  }, [rows, timed]);
  const height = CHART_HEIGHT + BRUSH_HEIGHT;

  return (
    <>
      <Box
        sx={{
          flexShrink: 0,
          height: LEGEND_HEIGHT,
          display: 'flex',
          alignItems: 'center',
          gap: '14px',
          px: '4px',
          fontSize: 12,
          color: ios.secondaryLabel,
          whiteSpace: 'nowrap',
          overflowX: 'auto',
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
        }}
      >
        {stats &&
          series.map((one) => (
            <Box key={one.key} sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: one.color }} />
              {one.label}
            </Box>
          ))}
      </Box>
      {/* 高度由頁面剩下的空間分，最少 height；圖放在絕對定位的一層裡，量得到這個高度 */}
      <Box
        sx={{
          position: 'relative',
          flex: `1 1 ${height}px`,
          minHeight: height,
          touchAction: 'pan-y',
          // 長按不選字、不跳出系統選單
          userSelect: 'none',
          WebkitTouchCallout: 'none',
        }}
      >
        {stats ? (
          <Box
            sx={{ position: 'absolute', inset: 0 }}
            {...longPress}
            // 滑桿上的按住是在拖範圍
            onPointerDown={(event) => event.target.closest('.recharts-brush') || longPress.onPointerDown(event)}
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                key={rows.length}
                data={rows}
                margin={{ left: 20, right: 0, top: 6, bottom: 0 }}
                onMouseMove={point}
                onTouchStart={point}
                onTouchMove={point}
              >
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="label"
                  height={30}
                  minTickGap={40}
                  interval="preserveStartEnd"
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  allowDecimals={Boolean(decimals)}
                  domain={hours ? [hours[0], hours.at(-1)] : [0, 'auto']}
                  ticks={hours}
                  tickFormatter={timed ? clock : undefined}
                  unit={metric === 'open' ? 'h' : undefined}
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  width={40}
                  axisLine={false}
                />
                <Tooltip cursor={{ fill: ios.fill }} content={tooltip(text)} />
                {/* 不放動畫：滑桿每動一格、每換一種看法，整張圖都會從頭再長一次，手機上拖滑桿會卡住 */}
                {series.map((one) =>
                  line ? (
                    <Line
                      key={one.key}
                      dataKey={(row) => row.values[one.key]}
                      name={one.label}
                      stroke={one.color}
                      strokeWidth={2}
                      dot={{ r: 2.5, fill: one.color, strokeWidth: 0 }}
                      isAnimationActive={false}
                    />
                  ) : (
                    <Bar
                      key={one.key}
                      dataKey={(row) => row.values[one.key]}
                      name={one.label}
                      stackId="one"
                      fill={one.color}
                      maxBarSize={28}
                      isAnimationActive={false}
                    />
                  )
                )}
                <Brush
                  dataKey="label"
                  height={BRUSH_HEIGHT}
                  stroke={ios.tint}
                  travellerWidth={12}
                  startIndex={range?.days === rows.length ? range.startIndex : undefined}
                  endIndex={range?.days === rows.length ? range.endIndex : undefined}
                  onChange={({ startIndex, endIndex }) => setRange({ days: rows.length, startIndex, endIndex })}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </Box>
        ) : failed ? (
          <FailureRetry error={failed} onRetry={onRetry} />
        ) : (
          <DeferredLoading />
        )}
      </Box>
      <ActionMenu
        open={Boolean(asking)}
        title={asking ? formatWeekdayDate(asking.from) : ''}
        onClose={() => setAsking(null)}
      >
        <ActionMenuItem
          onClick={() => {
            onDayClick(asking);
            setAsking(null);
          }}
        >
          {t('bizui.history.showDay')}
        </ActionMenuItem>
      </ActionMenu>
    </>
  );
});

/* 履歷的分析：上面選「看什麼」（次數、最早開鎖、最晚操作、開著多久、動過的台數）和「依什麼分」（門、人、方式），下面一張圖，
   佔滿外層（外層是直排的 flex）剩下的高度。數是雲端算好的（hooks/useHistoryStats 的 stats），這裡只畫。deviceNames：Map（裝置 → 名稱）。
   onDayClick(day)：長按某一天、在選單選了看那一天的履歷；onLoadEarlier(done)：再往前讀，done(failed)；更早沒有紀錄時（stats.hasEarlier 是 false）按鈕不能按，與電池曲線相同。 */
export default function HistoryStatsChart({ stats, failed, onRetry, deviceNames, onDayClick, onLoadEarlier }) {
  const { t } = useTranslation();
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [metric, setMetric] = useState('count');
  const [by, setBy] = useState('door');

  const loadEarlier = () => {
    setLoadingEarlier(true);
    onLoadEarlier(() => setLoadingEarlier(false));
  };
  const options = (group, keys) => keys.map((key) => ({ value: key, label: t(`bizui.history.${group}.${key}`) }));

  return (
    <Box sx={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', px: '12px', pb: '12px' }}>
      {stats && <RechartsStyle />}
      <Box sx={{ flexShrink: 0, display: 'flex', flexDirection: 'column', gap: '8px', pt: '4px', pb: '6px' }}>
        <Segmented fill value={metric} options={options('metric', Object.keys(METRICS))} onChange={setMetric} />
        <Segmented fill value={by} options={options('by', ['door', 'person', 'method'])} onChange={setBy} />
      </Box>
      <DayChart
        stats={stats}
        failed={failed}
        onRetry={onRetry}
        metric={metric}
        by={by}
        deviceNames={deviceNames}
        onDayClick={onDayClick}
      />
      {stats && (
        <LoadingButton
          loading={loadingEarlier}
          disabled={!stats.hasEarlier}
          disableElevation
          size="small"
          variant="outlined"
          onClick={loadEarlier}
          sx={{
            position: 'absolute',
            left: 12,
            bottom: 12,
            zIndex: 2,
            height: BRUSH_HEIGHT,
            minWidth: 56,
            p: 0,
            fontSize: 12,
            whiteSpace: 'nowrap',
            borderRadius: '8px',
            border: 0,
            color: ios.tint,
            bgcolor: ios.tintFill,
            '&:hover': { border: 0, bgcolor: ios.tintFill },
            '&.Mui-disabled': { border: 0 },
          }}
        >
          {t('pages.sesameAccessControlDevice.index.LoadEarlier')}
        </LoadingButton>
      )}
    </Box>
  );
}
