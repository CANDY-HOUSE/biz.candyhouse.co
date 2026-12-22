import { useState } from 'react';
import AppRefreshIndicator from './AppRefreshIndicator';
import { usePullRefresh } from '@/hooks/usePullRefresh';

export default function AppPullRefresh() {
  const [refreshing, setRefreshing] = useState(false);
  const distance = usePullRefresh(!refreshing, () => {
    setRefreshing(true);
    window.location.reload();
  });
  return <AppRefreshIndicator distance={distance} refreshing={refreshing} />;
}
