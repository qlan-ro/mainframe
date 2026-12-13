import { mfToast } from '@/lib/toast';

export function dismissFileLoadError(key: string) {
  mfToast.dismissIfActive(`file-open-${key}`);
}

export function reportFileLoadError(key: string, path: string, message = 'File not found or unreadable') {
  mfToast.error('Could not open file', { id: `file-open-${key}`, description: `${message}\n${path}` });
  return { status: 'error' as const, message };
}
