import { Component, lazy, Suspense, useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { failureMessage } from '@/services/operationFailure';

export function DeferredLoading() {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
      <CircularProgress />
    </Box>
  );
}

// A whole page with nothing to show yet (logging in, reading the account, reading a tab's list): the spinner alone, in
// the middle of the screen wherever it is rendered from, so one stage handing over to the next does not move it.
export function PageLoading() {
  return (
    <Box sx={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
      <CircularProgress />
    </Box>
  );
}

// 讀不到內容時留在原處的失敗畫面：句子與底層原因寫在「重試」上方。
export function FailureRetry({ error, onRetry }) {
  const { t } = useTranslation();
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, p: 3 }}>
      <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', overflowWrap: 'anywhere' }}>
        {failureMessage(t, error)}
      </Typography>
      <Button onClick={onRetry}>{t('bizui.common.retry')}</Button>
    </Box>
  );
}

// Without a boundary, a page whose code cannot be fetched (offline, a file replaced by a release) blanks the whole app.
class DeferredBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError(error) {
    return { failed: true, error };
  }

  render() {
    const { failed, error } = this.state;
    return failed ? <FailureRetry error={error} onRetry={this.props.onRetry} /> : this.props.children;
  }
}

// Keep the loading boundary inside the destination so navigation and the APP shell stay mounted.
// fallback：讀取中顯示的內容，整頁入口傳 <PageLoading />，與下一階段的轉圈同位。
export default function deferredComponent(load, fallback = <DeferredLoading />) {
  let Destination = lazy(load);
  return function DeferredComponent(props) {
    const [attempt, setAttempt] = useState(0);
    // A failed lazy component keeps its failure, so a retry needs a new one.
    const retry = () => {
      Destination = lazy(load);
      setAttempt(attempt + 1);
    };
    return (
      <DeferredBoundary key={attempt} onRetry={retry}>
        <Suspense fallback={fallback}>
          <Destination {...props} />
        </Suspense>
      </DeferredBoundary>
    );
  };
}
