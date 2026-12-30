import { Progress } from '@/components/ui/progress';
import { usePhoneUploads } from '../controller/phone-uploads';

/** Under a message whose pictures the phone is still sending: which one, and how far it is. */
export function PhoneUploadLine({ clientId }: { clientId: string }) {
  const upload = usePhoneUploads(({ uploads }) => uploads.find(({ key }) => key === clientId));
  if (!upload?.total || upload.attachmentIds || upload.failed) return null;
  const { at = 1, total, part = 0 } = upload;
  const label = total > 1 ? `Sending picture ${at} of ${total}` : 'Sending picture';
  return (
    <div data-testid="chat-user-message-uploading" className="flex items-center justify-end gap-2">
      <Progress value={Math.round(part * 100)} aria-label={label} className="h-1 w-16" />
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}
