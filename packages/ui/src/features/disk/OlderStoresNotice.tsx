import { useEffect } from 'react';
import { readOlderStores } from '@/lib/api/disk';
import { mfToast } from '@/lib/toast';

/** Says at the start that files of an older version hold tasks or automations missing here. */
export function OlderStoresNotice({ port }: { port: number }) {
  useEffect(() => {
    let current = true;
    void readOlderStores(port).then(
      (stores) => {
        if (!current || stores.length === 0) return;
        const what = stores.map((store) => store.holds).join(' and ');
        const where = stores.map((store) => store.path).join(' and ');
        mfToast.permission(`Some ${what} are missing here`, {
          id: `older-stores-${port}`,
          description: `An older version of Mainframe changed them after the update. They are still in ${where}. Move that away to stop this message.`,
        });
      },
      (error: unknown) => console.warn('[older-stores]', error),
    );
    return () => {
      current = false;
    };
  }, [port]);
  return null;
}
