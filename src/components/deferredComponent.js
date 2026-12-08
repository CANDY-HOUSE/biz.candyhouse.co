import { Component, lazy, Suspense, useState } from 'react';
import { Box, Button, CircularProgress } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { reportFailure } from '@/services/operationFailure';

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

function DeferredRetry({ onRetry }) {
  const { t } = useTranslation();
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
      <Button onClick={onRetry}>{t('bizui.common.retry')}</Button>
    </Box>
  );
}

// Without a boundary, a page whose code cannot be fetched (offline, a file replaced by a release) blanks the whole app.
class DeferredBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    reportFailure('components/deferredComponent', error);
  }

  render() {
    return this.state.failed ? <DeferredRetry onRetry={this.props.onRetry} /> : this.props.children;
  }
}

// Keep the loading boundary inside the destination so navigation and the APP shell stay mounted.
export default function deferredComponent(load) {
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
        <Suspense fallback={<DeferredLoading />}>
          <Destination {...props} />
        </Suspense>
      </DeferredBoundary>
    );
  };
}
