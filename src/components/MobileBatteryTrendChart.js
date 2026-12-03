import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Card, Box, ToggleButtonGroup, ToggleButton, IconButton, Popper } from '@mui/material';
import { LoadingButton } from '@mui/lab';
import DeleteIcon from '@mui/icons-material/Delete';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Brush } from 'recharts';
import { useTranslation } from 'react-i18next';
import { ios, hairline } from '@/theme/appHomeStyle';

// Chart colors: the brand tint for the main line and a lighter one beside it.
const HIGH = ios.tint;
const LOW = '#8ED8DA';

const MobileBatteryTrendChart = ({
  chartData = [],
  lightLoadDataKey = 'light',
  heavyLoadDataKey = 'heavy',
  lightPercentageKey = 'lightPercentage',
  heavyPercentageKey = 'heavyPercentage',
  lightLoadString = 'pages.sesameAccessControlDevice.index.LightV',
  heavyLoadString = 'pages.sesameAccessControlDevice.index.HeavyV',
  xAxisDataKey = 'time',
  height = 400,
  onLoadMore,
  lastKey,
  onDeleteItemPress, // 回调函数
  showDeleteButton = false, // 是否显示删除按钮
  isMenuOpen = false,
  enablePressDeleteTrigger = false,
}) => {
  const { t } = useTranslation();
  const [brushStartIndex, setBrushStartIndex] = useState(0);
  const [brushEndIndex, setBrushEndIndex] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const containerRef = useRef(null);
  const activePayloadRef = useRef(null); // 存储当前激活的数据点
  const virtualAnchorRef = useRef({
    getBoundingClientRect: () => new DOMRect(0, 0, 0, 0),
  });
  const tooltipStateRef = useRef({ active: false, payload: null, coordinate: null });
  const [yAxisUnit, setYAxisUnit] = useState('%');
  const [popperOpen, setPopperOpen] = useState(false);
  const [popperData, setPopperData] = useState(null);
  const [popperPosition, setPopperPosition] = useState(null);
  const [isTooltipLocked, setIsTooltipLocked] = useState(false);
  const [popperPlacement, setPopperPlacement] = useState('top-start');
  const [chartResetKey, setChartResetKey] = useState(0);
  const prevIsMenuOpenRef = useRef(isMenuOpen);
  const chartHeaderHeight = 45;
  const chartInnerHeight = Math.max(height - chartHeaderHeight, 200);

  const resetTooltipState = () => {
    activePayloadRef.current = null;
    tooltipStateRef.current = {
      active: false,
      payload: null,
      coordinate: null,
    };

    setIsTooltipLocked(false);
    setPopperOpen(false);
    setPopperData(null);
    setPopperPosition(null);
    setPopperPlacement('top-start');
  };

  const lineDataKeyMap = {
    V: {
      light: lightLoadDataKey,
      heavy: heavyLoadDataKey,
      yRange: [0, 'auto'],
    },
    '%': {
      light: lightPercentageKey,
      heavy: heavyPercentageKey,
      yRange: [0, 100],
    },
  };

  const dataSource = useMemo(() => {
    return {
      main: chartData,
      high: lineDataKeyMap[yAxisUnit].light,
      low: lineDataKeyMap[yAxisUnit].heavy,
      yRange: lineDataKeyMap[yAxisUnit].yRange,
    };
  }, [chartData, yAxisUnit]);

  useEffect(() => {
    setBrushStartIndex(0);
    setBrushEndIndex(chartData.length - 1);
    setTimeout(() => {
      setLoadingMore(false);
    }, 500);
  }, [chartData]);

  const handleLoadMore = (e) => {
    e.stopPropagation();
    if (!onLoadMore) return;
    setLoadingMore(true);
    onLoadMore();
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handleMouseDown = (e) => {
      if (e.target?.closest?.('.recharts-brush') || e.target?.closest?.('[data-loadmore-button]')) return;
      if (enablePressDeleteTrigger && onDeleteItemPress && activePayloadRef.current) {
        setIsTooltipLocked(true);
        onDeleteItemPress(activePayloadRef.current);
      }
    };
    container.addEventListener('mousedown', handleMouseDown);
    return () => {
      container.removeEventListener('mousedown', handleMouseDown);
    };
  }, [enablePressDeleteTrigger, onDeleteItemPress]);

  const dateLabels = useMemo(
    () => new Map(chartData.map((item) => [item[xAxisDataKey], item.date])),
    [chartData, xAxisDataKey]
  );
  const formatXAxis = (value) => dateLabels.get(value) ?? value;

  const closePopper = () => {
    setPopperOpen(false);
    setPopperData(null);
    setPopperPosition(null);
  };

  const updateVirtualAnchor = (coordinate) => {
    const container = containerRef.current;
    if (!container || !coordinate) return;
    const rect = container.getBoundingClientRect();
    const left = rect.left + coordinate.x;
    const top = rect.top + coordinate.y;
    virtualAnchorRef.current = {
      getBoundingClientRect: () => new DOMRect(left, top, 0, 0),
    };
  };

  const getPopperPlacement = (coordinate) => {
    const container = containerRef.current;
    if (!container || !coordinate) return 'top-start';
    const containerWidth = container.clientWidth || 0;
    return coordinate.x > containerWidth * 0.65 ? 'top-end' : 'top-start';
  };

  const TooltipContent = ({ payloadData, payloadList }) => {
    return (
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
          display: 'flex',
          gap: 1,
          alignItems: 'center',
          boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
        }}
      >
        <Box sx={{ flex: 1 }}>
          <p style={{ margin: 0, marginBottom: 0, color: ios.secondaryLabel }}>{payloadData?.[xAxisDataKey]}</p>
          {(payloadList || []).map((entry, index) => (
            <p key={index} style={{ margin: 0, marginBottom: 0, fontWeight: 600, color: entry.color }}>
              {`${entry.name}: ${isNaN(entry.value) ? '' : entry.value + yAxisUnit}`}
            </p>
          ))}
        </Box>
        {showDeleteButton && (
          <IconButton
            data-delete-button="true"
            sx={{
              p: 1,
              width: 32,
              height: 32,
              color: 'error.main',
              pointerEvents: 'auto',
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (onDeleteItemPress && activePayloadRef.current) {
                setIsTooltipLocked(true);
                onDeleteItemPress(activePayloadRef.current);
              }
            }}
            onTouchEnd={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (onDeleteItemPress && activePayloadRef.current) {
                setIsTooltipLocked(true);
                onDeleteItemPress(activePayloadRef.current);
              }
            }}
          >
            <DeleteIcon sx={{ fontSize: 16 }} />
          </IconButton>
        )}
      </Box>
    );
  };

  const CustomTooltip = ({ active, payload, coordinate }) => {
    if (active && payload && payload.length) {
      const nextPayload = {
        payload: payload[0].payload,
        dataKeys: {
          light: dataSource.high,
          heavy: dataSource.low,
        },
        payloadList: payload,
        coordinate,
      };
      activePayloadRef.current = nextPayload;
      tooltipStateRef.current = {
        active: true,
        payload: nextPayload,
        coordinate,
      };
    } else {
      activePayloadRef.current = null;
      tooltipStateRef.current = {
        active: false,
        payload: null,
        coordinate: null,
      };
    }
    return null;
  };

  const handleUnitChange = (event, newUnit) => {
    if (newUnit !== null && newUnit !== yAxisUnit) {
      resetTooltipState();
      setYAxisUnit(newUnit);
    }
  };

  // iOS segmented control, the same look as the tabs above the chart.
  const segmentedSx = {
    p: '2px',
    bgcolor: ios.fill,
    borderRadius: '9px',
    '& .MuiToggleButton-root': {
      px: '12px',
      py: '4px',
      border: 0,
      borderRadius: '7px !important',
      fontSize: 13,
      lineHeight: '18px',
      textTransform: 'none',
      color: ios.label,
      '&:hover': { bgcolor: 'transparent' },
      '&.Mui-selected, &.Mui-selected:hover': {
        bgcolor: ios.segment,
        fontWeight: 600,
        boxShadow: '0 3px 8px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.04)',
      },
    },
  };

  const ChartHeader = () => {
    return (
      <Box
        sx={{
          height: chartHeaderHeight,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: '4px',
          boxSizing: 'border-box',
        }}
      >
        <ToggleButtonGroup
          value={yAxisUnit}
          exclusive
          onChange={handleUnitChange}
          sx={segmentedSx}
          aria-label="y-axis unit"
        >
          <ToggleButton value="V" aria-label="voltage" disableRipple>
            {t('pages.sesameAccessControlDevice.index.VoltageValue')}
          </ToggleButton>

          <ToggleButton value="%" aria-label="percentage" disableRipple>
            {t('pages.sesameAccessControlDevice.index.Percentage')}
          </ToggleButton>
        </ToggleButtonGroup>

        <Box sx={{ display: 'flex', gap: '14px', fontSize: 12, color: ios.secondaryLabel }}>
          {[
            [HIGH, lightLoadString],
            [LOW, heavyLoadString],
          ].map(([color, label]) => (
            <Box key={label} sx={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color }} />
              {t(label)}
            </Box>
          ))}
        </Box>
      </Box>
    );
  };

  const handleBrushChange = (e) => {
    if (e && e.startIndex !== undefined && e.endIndex !== undefined) {
      setBrushStartIndex(e.startIndex);
      setBrushEndIndex(e.endIndex);
    }
  };

  useEffect(() => {
    const wasMenuOpen = prevIsMenuOpenRef.current;

    if (wasMenuOpen && !isMenuOpen) {
      resetTooltipState();
      setChartResetKey((prev) => prev + 1);
    }

    prevIsMenuOpenRef.current = isMenuOpen;
  }, [isMenuOpen]);

  useEffect(() => {
    let frameId = null;

    const syncPopper = () => {
      const { active, payload, coordinate } = tooltipStateRef.current;

      if (active && payload && coordinate) {
        if (!isTooltipLocked) {
          updateVirtualAnchor(coordinate);
          setPopperPlacement((prev) => {
            const nextPlacement = getPopperPlacement(coordinate);
            return prev === nextPlacement ? prev : nextPlacement;
          });
          setPopperData((prev) => {
            const prevTimestamp = prev?.payload?.timestamp;
            const nextTimestamp = payload?.payload?.timestamp;
            const samePosition = popperPosition?.x === coordinate.x && popperPosition?.y === coordinate.y;
            if (prevTimestamp === nextTimestamp && samePosition) {
              return prev;
            }
            return {
              payload: payload.payload,
              payloadList: payload.payloadList,
            };
          });
          setPopperPosition((prev) => {
            if (prev?.x === coordinate.x && prev?.y === coordinate.y) {
              return prev;
            }
            return coordinate;
          });
          setPopperOpen(true);
        }
      } else {
        if (!isTooltipLocked) {
          closePopper();
        }
      }

      frameId = requestAnimationFrame(syncPopper);
    };

    frameId = requestAnimationFrame(syncPopper);

    return () => {
      if (frameId) {
        cancelAnimationFrame(frameId);
      }
    };
  }, [isTooltipLocked, popperPosition]);

  useEffect(() => {
    if (!isTooltipLocked && popperOpen && popperPosition) {
      updateVirtualAnchor(popperPosition);
    }
  }, [popperOpen, popperPosition]);

  useEffect(() => {
    const handleWindowChange = () => {
      if (popperOpen && popperPosition) {
        updateVirtualAnchor(popperPosition);
      }
    };
    window.addEventListener('resize', handleWindowChange);
    window.addEventListener('scroll', handleWindowChange, true);
    return () => {
      window.removeEventListener('resize', handleWindowChange);
      window.removeEventListener('scroll', handleWindowChange, true);
    };
  }, [popperOpen, popperPosition]);

  return (
    <>
      <style>
        {`
        .recharts-surface {
          user-select: none;
          outline: none;
        }
        .recharts-surface g[tabindex] {
          user-select: none;
          outline: none;
        }
        .recharts-cartesian-grid line {
          stroke: var(--ios-separator);
        }
        .recharts-cartesian-axis-tick-value {
          fill: var(--ios-secondaryLabel);
        }
        .recharts-layer.recharts-brush > rect:first-child {
          stroke: none;
          fill: var(--ios-fill);
          rx: 8px;
        }
        .recharts-layer.recharts-brush .recharts-brush-slide {
          fill: #28AEB1;
          fill-opacity: 0.18;
        }
        .recharts-layer.recharts-brush .recharts-brush-traveller rect {
          rx: 4px;
        }
        .recharts-layer.recharts-brush .recharts-brush-traveller {
          stroke-width: 1;
          user-select: none;
          outline: none;
          -webkit-tap-highlight-color: transparent;
        }
        .recharts-layer .recharts-brush-texts text {
          font-size: 10px;
          fill: var(--ios-secondaryLabel);
        }
        .recharts-layer .recharts-brush-texts text:first-child {
          transform: translate(55px, -24px);
        }
        .recharts-layer .recharts-brush-texts text:last-child {
          transform: translate(-55px, -24px);
        }
        .recharts-wrapper {
          user-select: none;
          -webkit-user-select: none;
          -moz-user-select: none;
          -ms-user-select: none;
          -webkit-touch-callout: none;
        }
        `}
      </style>
      <Card sx={{ p: 0, boxShadow: 'none', bgcolor: 'transparent', backgroundImage: 'none' }}>
        <ChartHeader />
        <div ref={containerRef} style={{ touchAction: 'pan-y', position: 'relative' }}>
          {onLoadMore && (
            <Box
              data-loadmore-button="true"
              sx={{
                position: 'absolute',
                left: 0,
                top: chartInnerHeight - 45,
                zIndex: 2,
              }}
            >
              <LoadingButton
                loading={loadingMore}
                disabled={!lastKey}
                disableElevation
                size="small"
                variant="outlined"
                onClick={handleLoadMore}
                sx={{
                  height: 30,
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
            </Box>
          )}
          <ResponsiveContainer width="100%" height={chartInnerHeight}>
            <LineChart
              key={`${yAxisUnit}-${chartResetKey}`}
              data={dataSource.main}
              margin={{ left: 20, right: 0, top: 6, bottom: 0 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey={xAxisDataKey}
                tickFormatter={formatXAxis}
                height={48}
                minTickGap={100}
                interval="preserveStartEnd"
                tick={{ fontSize: 11 }}
                tickLine={false}
                padding={{ left: 0, right: 0 }}
                axisLine={false}
              />
              <YAxis
                unit={yAxisUnit}
                tick={{ fontSize: 11 }}
                tickLine={false}
                domain={dataSource.yRange}
                width={40}
                axisLine={false}
              />
              <Tooltip content={<CustomTooltip />} wrapperStyle={{ display: 'none' }} />
              <Line
                dataKey={dataSource.high}
                stroke={HIGH}
                name={t(lightLoadString)}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: ios.card }}
                strokeWidth={2}
                strokeLinejoin="round"
                connectNulls={true}
                animationDuration={1000}
              />
              <Line
                dataKey={dataSource.low}
                stroke={LOW}
                name={t(heavyLoadString)}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: ios.card }}
                strokeWidth={2}
                strokeLinejoin="round"
                connectNulls={true}
                animationDuration={1000}
              />
              <Brush
                dataKey={xAxisDataKey}
                alwaysShowText
                height={30}
                stroke={ios.tint}
                travellerWidth={12}
                startIndex={brushStartIndex}
                endIndex={brushEndIndex}
                onChange={handleBrushChange}
                tickFormatter={formatXAxis}
                y={chartInnerHeight - 45}
              />
            </LineChart>
          </ResponsiveContainer>
          <Popper
            open={popperOpen && !!popperData}
            anchorEl={virtualAnchorRef.current}
            placement={popperPlacement}
            modifiers={[
              {
                name: 'offset',
                options: { offset: popperPlacement === 'top-end' ? [-12, -10] : [12, -10] },
              },
              {
                name: 'preventOverflow',
                options: { padding: 8 },
              },
            ]}
            sx={{ zIndex: 1300, pointerEvents: 'auto' }}
          >
            <TooltipContent payloadData={popperData?.payload} payloadList={popperData?.payloadList || []} />
          </Popper>
        </div>
      </Card>
    </>
  );
};

export default MobileBatteryTrendChart;
