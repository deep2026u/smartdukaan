import { useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { Alert } from './dialogs';

/** For pull-to-refresh: props for a RefreshControl that loads the latest data. */
export function useRefresh() {
  const pull = useAppStore((s) => s.pullLatestFromCloud);
  const [refreshing, setRefreshing] = useState(false);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await pull();
    } catch {
      Alert.alert('No Internet', 'Showing what is saved on this phone. New work uploads by itself later.');
    } finally {
      setRefreshing(false);
    }
  }
  return { refreshing, onRefresh };
}
