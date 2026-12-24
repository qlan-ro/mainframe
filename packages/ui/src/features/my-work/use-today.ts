import { useState } from 'react';
import { type TodayItem, readToday, writeToday } from './my-work-storage';

const unsavedToday = new Map<string | null, TodayItem[]>();

export function useToday(accountId: string | null) {
  const [items, setItems] = useState(() => unsavedToday.get(accountId) ?? readToday(accountId));
  const [failed, setFailed] = useState(() => unsavedToday.has(accountId));

  function save(next: TodayItem[]) {
    setItems(next);
    try {
      writeToday(accountId, next);
      unsavedToday.delete(accountId);
      setFailed(false);
    } catch {
      unsavedToday.set(accountId, next);
      setFailed(true);
    }
  }

  return { items, failed, save };
}
