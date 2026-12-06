import { lazy, Suspense } from 'react';
import { Box, CircularProgress } from '@mui/material';

export function DeferredLoading() {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
      <CircularProgress size={24} />
    </Box>
  );
}

// A whole page with nothing to show yet (logging in, reading the account, reading a tab's list): the spinner alone, in
// the middle of the screen wherever it is rendered from, so one stage handing over to the next does not move it.
export function PageLoading() {
  return (
    <Box sx={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
      <CircularProgress size={24} />
    </Box>
  );
}

// Keep the loading boundary inside the destination so navigation and the APP shell stay mounted.
export default function deferredComponent(load) {
  const Component = lazy(load);
  return function DeferredComponent(props) {
    return (
      <Suspense fallback={<DeferredLoading />}>
        <Component {...props} />
      </Suspense>
    );
  };
}
