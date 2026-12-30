import { useState } from 'react';
import { guardedLocalStorage as storage } from '@/lib/guarded-storage';
import type { PickRequest } from '../use-directory-picker';

function restore(key: string | undefined, existing?: string[]): string[] {
  if (!key) return [];
  try {
    const saved: unknown = JSON.parse(storage.getItem(key) ?? '[]');
    return Array.isArray(saved) ? saved.filter((path) => typeof path === 'string' && !existing?.includes(path)) : [];
  } catch {
    return [];
  }
}

export function useFolderTicks(request: PickRequest, worker: string) {
  const multiple = !!request.onMultiple;
  const key = multiple && request.scope ? 'mf:folder-ticks:' + JSON.stringify([worker, request.scope]) : undefined;
  const [picked, set] = useState(() => restore(key, request.existing));
  const [changed, mark] = useState(false);
  function choose(path: string) {
    if (request.existing?.includes(path)) return;
    const paths = picked.includes(path) ? picked.filter((p) => p !== path) : multiple ? [...picked, path] : [path];
    mark(true);
    set(paths);
    if (key) storage.setItem(key, JSON.stringify(paths));
  }
  function navigate() {
    if (!multiple) set([]);
    mark(false);
  }
  return { picked, choose, changed, navigate, clear: () => key && storage.removeItem(key) };
}
