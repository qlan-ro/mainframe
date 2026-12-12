import { mfToast } from '@/lib/toast';

export function reportFileLoadError(path: string, message = 'File not found or unreadable') {
  mfToast.error('Could not open file', { id: `file-open-${path}`, description: `${message}\n${path}` });
  return { status: 'error' as const, message };
}
