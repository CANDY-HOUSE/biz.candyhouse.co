import { useEffect, useRef } from 'react';
import { Box, CircularProgress } from '@mui/material';

/* 清單最後的哨兵：捲進畫面就呼叫 onMore() 往下讀一頁。還有下一頁時才放這個零件；onMore 要是不變的函式（useCallback）。 */
export default function LoadMore({ onMore }) {
  const sentinel = useRef(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && onMore());
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [onMore]);
  return (
    <Box ref={sentinel} sx={{ display: 'flex', justifyContent: 'center', py: '8px' }}>
      <CircularProgress size={18} />
    </Box>
  );
}
