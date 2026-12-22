import { Box, CircularProgress } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { pullRefreshThreshold } from '@/hooks/usePullRefresh';

// In-flow space moves the page content without changing sortable transforms. The spinner is the one every loading
// state uses: its arc follows the pull, then turns while refreshing.
export default function AppRefreshIndicator({ distance = 0, refreshing = false }) {
  const { t } = useTranslation();
  const height = refreshing ? Math.max(distance, 56) : distance;
  const progress = Math.max(0, Math.min(distance / pullRefreshThreshold, 1));
  return (
    <Box
      style={{ height, transition: distance > 0 ? 'none' : undefined }}
      sx={{
        flexShrink: 0,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
        transition: 'height 220ms ease-out',
        '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
      }}
    >
      {height > 0 && (
        <CircularProgress
          aria-label={t('appHome.refreshing')}
          variant={refreshing ? 'indeterminate' : 'determinate'}
          value={progress * 100}
        />
      )}
    </Box>
  );
}
