import { mfToast } from '@/lib/toast';

export async function copySessionId(id: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(id);
    mfToast.success('Session ID copied');
  } catch {
    mfToast.error('Couldn’t copy the session ID');
  }
}
