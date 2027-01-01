import React, { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Box, CircularProgress, List, ListItem, ListItemIcon, ListItemText, SvgIcon, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { SvgArrow } from '@/assets/svg/svgLock';
import ActionMenu, { ActionMenuItem } from './ActionMenu';
import { CmHistoryExt } from './biz/device/CmHistoryExt';
import { Buffer } from 'buffer';
import { formatTime, formatWeekdayDate } from '@/utils/dateTime';
import { ios, hairline } from '@/theme/appHomeStyle';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { gUtils } from '@/utils/gUtils';
import { hub3HistoryTargetLabel } from '@/utils/hub3HistoryTarget';
import { scrollTopAfter } from '@/utils/historyScroll';

// Rows scroll under the sticky date; these corners keep the card's top rounded to match its bottom.
const corner = (at) => ({
  content: '""',
  position: 'absolute',
  top: '100%',
  width: ios.cardRadius,
  height: ios.cardRadius,
  pointerEvents: 'none',
  background: `radial-gradient(circle at ${at}, transparent calc(${ios.cardRadius} - 0.5px), ${ios.background} ${ios.cardRadius})`,
});
const stuckCornersSx = {
  '&::before': { ...corner('100% 100%'), left: 16 },
  '&::after': { ...corner('0 100%'), right: 16 },
};

const MobileDeviceHistory = ({
  histories,
  loading = false,
  hasMore = false,
  onLoadMore,
  onHide,
  onItemClick,
  inset = false,
}) => {
  const [groupedHistories, setGroupedHistories] = useState([]);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const scrollRef = useRef(null);
  const containerRef = useRef(null);
  const [isLoading, setIsLoading] = useState(false);
  const loadMoreTriggerRef = useRef(null);
  // After a failed page the trigger is still in view: wait until it has left before loading again.
  const loadFailed = useRef(false);
  const rowHeight = 64;
  const longPressTimer = useRef(null);
  const longPressFired = useRef(false);
  const longPressThreshold = 500;
  // 長按的那一筆：從底部滑出選單，選刪除就叫 onHide(那一筆)。有給 onHide 的清單才能長按刪除
  const [picked, setPicked] = useState(null);
  const { t } = useTranslation();
  const { gManageDevice } = useContext(GlobalStateContext);
  // Hub3 Pro 的记录在时间后面标出操作的是哪一路（继电器 1 / JEM-A 门锁 2 …）
  const hub3ProIds = useMemo(
    () =>
      new Set(
        (gManageDevice?.companyDevices || [])
          .filter((d) => gUtils.isHub3Pro(d.deviceModel))
          .map((d) => d.deviceUUID?.toUpperCase())
      ),
    [gManageDevice?.companyDevices]
  );
  const getSecondaryText = (item) => {
    const time = formatTime(item.timestamp);
    const target = hub3ProIds.has(item.device_id?.toUpperCase()) ? hub3HistoryTargetLabel(item.parameter) : '';
    return target ? `${time} · ${target}` : time;
  };

  // 按日期分组历史记录
  const groupHistoriesByDate = (histories) => {
    const sorted = [...histories].sort((a, b) => a.timestamp - b.timestamp);
    const grouped = {};
    sorted.forEach((item) => {
      const dateKey = formatWeekdayDate(item.timestamp);
      if (!grouped[dateKey]) {
        grouped[dateKey] = [];
      }
      grouped[dateKey].push(item);
    });
    return Object.keys(grouped).map((date) => ({
      date,
      items: grouped[date],
    }));
  };

  // 清單換內容前的捲動位置與最新一筆（最新的在最下面）：上面接了舊紀錄、下面多了新紀錄各捲到哪裡見 scrollTopAfter
  const prevScrollInfo = useRef({ height: 0, top: 0 });
  const newest = useRef(null);
  useEffect(() => {
    if (histories && histories.length > 0) {
      const grouped = groupHistoriesByDate(histories);
      if (scrollRef.current && !isInitialLoad) {
        prevScrollInfo.current = {
          height: scrollRef.current.scrollHeight,
          top: scrollRef.current.scrollTop,
          client: scrollRef.current.clientHeight,
          newest: newest.current,
        };
      }
      const last = grouped[grouped.length - 1].items.at(-1);
      newest.current = `${last.device_id}:${last.timestamp}`;
      setGroupedHistories(grouped);
    } else {
      setGroupedHistories([]);
    }
  }, [histories, isInitialLoad]);

  useLayoutEffect(() => {
    if (groupedHistories.length > 0 && scrollRef.current) {
      if (isInitialLoad) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        setIsInitialLoad(false); // 使用 setState
      } else {
        const top = scrollTopAfter(
          prevScrollInfo.current,
          { height: scrollRef.current.scrollHeight, newest: newest.current },
          rowHeight
        );
        if (top !== null) scrollRef.current.scrollTop = top;
      }
    }
  }, [groupedHistories, isInitialLoad]);

  useEffect(() => {
    if (!loadMoreTriggerRef.current || !hasMore || isInitialLoad) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (!entry.isIntersecting) {
          loadFailed.current = false;
          return;
        }
        if (!loadFailed.current && !isLoading && hasMore) {
          setIsLoading(true);
          if (onLoadMore) {
            onLoadMore((failed) => {
              setTimeout(() => {
                loadFailed.current = !!failed;
                setIsLoading(false);
              }, 100);
            });
          }
        }
      },
      {
        root: scrollRef.current,
        rootMargin: '50px',
        threshold: 0.1,
      }
    );
    observer.observe(loadMoreTriggerRef.current);
    return () => {
      if (loadMoreTriggerRef.current) {
        observer.unobserve(loadMoreTriggerRef.current);
      }
    };
  }, [hasMore, isLoading, onLoadMore, isInitialLoad]); // 添加 isInitialLoad 到依赖项

  const handleTouchStart = (e, item) => {
    longPressFired.current = false;
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true;
      if (onHide) {
        e.preventDefault();
        setPicked(item);
      }
    }, longPressThreshold);
  };

  const handleTouchEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleTouchMove = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleItemClick = (item) => {
    if (longPressFired.current) {
      longPressFired.current = false;
      return;
    }
    onItemClick?.(item);
  };

  const getPrimaryTitle = (item) => {
    const userName = item.history_tag
      ? Buffer.from(
          typeof item.history_tag === 'object' ? Object.values(item.history_tag) : item.history_tag,
          'base64'
        ).toString('utf8')
      : CmHistoryExt.ManualContent({ type: item.type });

    // Bot2/Bot3 script history
    if (item.botHistoryMode === 'script') {
      return item.botAlias ? `${userName} ${item.botAlias}` : userName;
    }

    // Bot2/Bot3 widget click history
    if (item.botHistoryMode === 'widget') {
      return CmHistoryExt.WidgetClickContent({ name: userName });
    }

    // Bot2/Bot3 manual click history
    if (item.botHistoryMode === 'manual') {
      return CmHistoryExt.ManualClickContent();
    }

    return userName;
  };

  return (
    <Box
      ref={containerRef}
      sx={{
        width: '100%',
        height: '100%',
        position: 'relative',
      }}
    >
      {loading && (
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <CircularProgress />
        </Box>
      )}
      <Box
        ref={scrollRef}
        sx={{
          width: '100%',
          height: '100%',
          overflowY: 'auto',
          overflowX: 'hidden',
          overscrollBehaviorY: 'contain',
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': {
            display: 'none',
          },
        }}
      >
        {hasMore && <Box ref={loadMoreTriggerRef} sx={{ height: 40 }} />}
        {groupedHistories.map((group, _groupIndex) => (
          <Box key={group.date} sx={{ pb: inset ? '8px' : 0 }}>
            <Box
              sx={{
                position: 'sticky',
                top: 0,
                bgcolor: inset ? ios.background : ios.card,
                height: 36,
                display: 'flex',
                alignItems: 'center',
                px: inset ? '32px' : '16px',
                zIndex: 1000,
                ...(inset && stuckCornersSx),
              }}
            >
              <Typography sx={{ fontSize: 13, fontWeight: 600, color: ios.secondaryLabel }}>{group.date}</Typography>
            </Box>
            <List
              sx={{
                p: 0,
                ...(inset && { mx: '16px', bgcolor: ios.card, borderRadius: ios.cardRadius, overflow: 'hidden' }),
              }}
            >
              {group.items.map((item, index) => (
                <ListItem
                  key={`${item.record_id}-${index}`}
                  sx={{
                    height: rowHeight,
                    py: 0,
                    userSelect: 'none',
                    cursor: 'pointer',
                    '&:active': { bgcolor: ios.pressed },
                    '&:not(:last-child)::after': {
                      content: '""',
                      position: 'absolute',
                      left: 56,
                      right: 0,
                      bottom: 0,
                      height: '1px',
                      borderBottom: hairline,
                    },
                  }}
                  onClick={() => handleItemClick(item)}
                  onTouchStart={(e) => handleTouchStart(e, item)}
                  onTouchEnd={handleTouchEnd}
                  onTouchMove={handleTouchMove}
                  onMouseDown={(e) => handleTouchStart(e, item)}
                  onMouseUp={handleTouchEnd}
                  onMouseLeave={handleTouchEnd}
                >
                  <ListItemIcon sx={{ minWidth: '2.5rem' }}>
                    <CmHistoryExt.StatusView type={item.type} />
                  </ListItemIcon>
                  <ListItemText
                    sx={{ minWidth: 0 }}
                    primary={
                      <Typography noWrap sx={{ fontSize: { xs: 17, md: 16 }, color: ios.label }}>
                        {getPrimaryTitle(item)}
                      </Typography>
                    }
                    secondary={
                      <Typography sx={{ fontSize: 13, color: ios.secondaryLabel, mt: '2px' }}>
                        {getSecondaryText(item)}
                      </Typography>
                    }
                  />
                  {item.deviceName?.length > 0 && (
                    <Typography
                      noWrap
                      sx={{ flexShrink: 0, maxWidth: '45%', fontSize: 13, color: ios.secondaryLabel, pl: 2 }}
                    >
                      {item.deviceName}
                    </Typography>
                  )}
                  <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    <CmHistoryExt.ViaView
                      type={item.type}
                      botViaType={item.botViaType}
                      botHistoryMode={item.botHistoryMode}
                    />
                    <ListItemIcon sx={{ minWidth: 'auto' }}>
                      <SvgIcon component={SvgArrow} />
                    </ListItemIcon>
                  </Box>
                </ListItem>
              ))}
            </List>
          </Box>
        ))}
      </Box>
      <ActionMenu open={Boolean(picked)} onClose={() => setPicked(null)}>
        <ActionMenuItem
          danger
          onClick={() => {
            onHide(picked);
            setPicked(null);
          }}
        >
          {t('pages.ir.remote.delete')}
        </ActionMenuItem>
      </ActionMenu>
    </Box>
  );
};

export default MobileDeviceHistory;
