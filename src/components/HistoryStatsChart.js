import React, { memo, useMemo, useRef, useState } from 'react';
import { Box } from '@mui/material';
import { LoadingButton } from '@mui/lab';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Brush } from 'recharts';
import { useTranslation } from 'react-i18next';
import RechartsStyle from '@/components/RechartsStyle';
import { CmHistoryExt } from '@/components/biz/device/CmHistoryExt';
import { formatNumericDate } from '@/utils/dateTime';
import { ios, hairline } from '@/theme/appHomeStyle';

// 圖例第幾個就用第幾個顏色（第一個是品牌色），「其他」固定灰色
const COLORS = [ios.tint, '#F2A33A', '#5B8DEF', '#E5646E', '#8E6FD8', '#5FBF6B', '#D98AC0', '#B59A5B', '#8ED8DA'];
const LEGEND_HEIGHT = 28;
const CHART_HEIGHT = 200;
const BRUSH_HEIGHT = 30;

const tooltip = ({ active, payload, label }) =>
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
        .filter((entry) => entry.value > 0)
        .map((entry, index) => (
          <Box key={index} sx={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
            <Box sx={{ flexShrink: 0, width: 8, height: 8, borderRadius: '50%', bgcolor: entry.color }} />
            {`${entry.name}: ${entry.value}`}
          </Box>
        ))}
    </Box>
  ) : null;

/* 一張圖：一天一根疊起來的長條，mode 是 'devices'（按門）或 'people'（按人）。stats 還沒到時留同樣大小的空白。
   slider：這張圖帶滑桿。兩張圖用同一個 syncId，滑桿選的天數範圍由 recharts 同步到另一張。 */
const DayBars = memo(function DayBars({ stats, mode, deviceNames, slider, onDayClick }) {
  const { t } = useTranslation();
  // 這一次按下是不是從滑桿開始的：拖完滑桿放開時瀏覽器也會送 click，不算點了某一天
  const fromSlider = useRef(false);

  const series = useMemo(() => {
    const label = (entry) => {
      if (entry.key === 'others') return t('bizui.history.others');
      if (mode === 'devices') return deviceNames.get(entry.key) ?? entry.key;
      return entry.name ?? ((entry.type !== null && CmHistoryExt.ManualContent({ type: entry.type })) || entry.key);
    };
    // 次數最多的幾個各一種顏色，其餘合成「其他」
    const all = stats?.[mode] ?? [];
    const shown = all.length > COLORS.length ? [...all.slice(0, COLORS.length), { key: 'others' }] : all;
    return shown.map((entry, index) => ({
      key: entry.key,
      label: label(entry),
      color: entry.key === 'others' ? ios.tertiaryLabel : COLORS[index],
    }));
  }, [stats, mode, deviceNames, t]);

  // 一天裡不在圖例上的 key 算進「其他」
  const rows = useMemo(() => {
    const shown = new Set(series.map((one) => one.key));
    return (stats?.days ?? []).map((day) => {
      const counts = {};
      Object.entries(day[mode]).forEach(([key, count]) => {
        const at = shown.has(key) ? key : 'others';
        counts[at] = (counts[at] || 0) + count;
      });
      return { ...day, label: formatNumericDate(day.from), counts };
    });
  }, [stats, mode, series]);
  // 帶滑桿的那張多留滑桿的高度，兩張圖的長條區一樣高
  const height = CHART_HEIGHT + (slider ? BRUSH_HEIGHT : 0);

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
        }}
      >
        {stats && (
          <>
            <Box sx={{ fontSize: 13, fontWeight: 600, color: ios.label }}>
              {t(mode === 'devices' ? 'bizui.history.byDoor' : 'bizui.history.byPerson')}
            </Box>
            <Box
              sx={{
                flex: 1,
                minWidth: 0,
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                overflowX: 'auto',
                scrollbarWidth: 'none',
                '&::-webkit-scrollbar': { display: 'none' },
              }}
            >
              {series.map((one) => (
                <Box key={one.key} sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: one.color }} />
                  {one.label}
                </Box>
              ))}
            </Box>
          </>
        )}
      </Box>
      {/* 高度由頁面剩下的空間分，最少 CHART_HEIGHT；圖放在絕對定位的一層裡，量得到這個高度 */}
      <Box
        sx={{
          position: 'relative',
          flex: `1 1 ${height}px`,
          minHeight: height,
          touchAction: 'pan-y',
        }}
      >
        {stats && (
          <Box
            sx={{ position: 'absolute', inset: 0 }}
            onPointerDownCapture={(event) => {
              fromSlider.current = Boolean(event.target.closest('.recharts-brush'));
            }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                key={rows.length}
                data={rows}
                syncId="history-stats"
                margin={{ left: 20, right: 0, top: 6, bottom: 0 }}
                style={{ cursor: 'pointer' }}
                onClick={(state) => {
                  if (fromSlider.current) return;
                  const day = rows.find((row) => row.label === state?.activeLabel);
                  if (day) onDayClick(day);
                }}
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
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} width={40} axisLine={false} />
                <Tooltip cursor={{ fill: ios.fill }} content={tooltip} />
                {series.map((one) => (
                  <Bar
                    key={one.key}
                    dataKey={(row) => row.counts[one.key] || 0}
                    name={one.label}
                    stackId="one"
                    fill={one.color}
                    maxBarSize={28}
                    animationDuration={400}
                  />
                ))}
                {slider && <Brush dataKey="label" height={BRUSH_HEIGHT} stroke={ios.tint} travellerWidth={12} />}
              </BarChart>
            </ResponsiveContainer>
          </Box>
        )}
      </Box>
    </>
  );
});

/* 每天的操作次數：上面按門、下面按人，兩張圖同時顯示，佔滿外層（外層是直排的 flex）剩下的高度。
   次數是雲端算好的（hooks/useHistoryStats 的 stats），這裡只畫。deviceNames：Map（裝置 → 名稱）。
   下面那張圖的滑桿決定兩張圖看哪幾天。
   onDayClick(day)：點了某一天的長條；onLoadEarlier(done)：再往前讀，done(failed)；更早沒有紀錄時（stats.hasEarlier 是 false）按鈕不能按，與電池曲線相同。 */
export default function HistoryStatsChart({ stats, deviceNames, onDayClick, onLoadEarlier }) {
  const { t } = useTranslation();
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  const loadEarlier = () => {
    setLoadingEarlier(true);
    onLoadEarlier(() => setLoadingEarlier(false));
  };

  return (
    <Box sx={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', px: '12px', pb: '12px' }}>
      {stats && <RechartsStyle />}
      <DayBars stats={stats} mode="devices" deviceNames={deviceNames} onDayClick={onDayClick} />
      <DayBars stats={stats} mode="people" deviceNames={deviceNames} slider onDayClick={onDayClick} />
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
