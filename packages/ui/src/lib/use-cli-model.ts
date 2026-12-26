import { useEffect, useState } from 'react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { getEffectiveModel } from './api/adapters';
import { useAfterFirstPaint } from './after-first-paint';
import { supportsCliModel } from './cli-model';

const pending = new Map<string, Promise<string | null>>();

export function useCliModel(
  port: number | null,
  adapterId: string | undefined,
  projectId: string | undefined,
  chatId: string | undefined,
  draftFolder: string | undefined,
  refresh = '',
): string | null {
  const painted = useAfterFirstPaint();
  const key = JSON.stringify([port, adapterId, projectId, chatId, draftFolder, refresh]);
  const [result, setResult] = useState<{ key: string; model: string | null }>();
  useEffect(() => {
    if (!painted || port == null || !adapterId || !supportsCliModel(adapterId)) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      let request = pending.get(key);
      if (!request) {
        const scope = folderScope(chatId, draftFolder);
        request = getEffectiveModel(port, adapterId, projectId, scope).catch((error: unknown) => {
          console.warn('[model/useCliModel] resolution failed', error);
          return null;
        });
        pending.set(key, request);
        void request.finally(() => pending.delete(key));
      }
      const model = await request;
      if (!active) return;
      setResult({ key, model });
      if (chatId) timer = setTimeout(() => void read(), 5000);
    };
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [painted, key, port, adapterId, projectId, chatId, draftFolder]);
  return result?.key === key ? result.model : null;
}
