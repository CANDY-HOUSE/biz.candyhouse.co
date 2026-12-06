import { lazy, Suspense } from 'react';
import { Box, CircularProgress } from '@mui/material';

export function DeferredLoading() {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
      <CircularProgress size={24} />
    </Box>
  );
}

// A whole page that is not ready yet (logging in, reading the account): the spinner alone, in the middle.
export function PageLoading() {
  return (
    <Box sx={{ height: '100dvh', display: 'grid', placeItems: 'center' }}>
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
