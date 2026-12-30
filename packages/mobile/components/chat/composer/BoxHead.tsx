import type { ReactNode } from 'react';
import type { UnsentMessage } from '../../../lib/unsent-message';
import type { SelectedImage } from '../Composer';
import { AttachmentThumbs } from './AttachmentThumbs';
import { EditingBanner } from './EditingBanner';
import { QuotePill } from './QuotePill';
import { UnsentCard } from './UnsentCard';

interface Props {
  draftKey: string;
  voicePanel?: ReactNode;
  isEditing: boolean;
  onEndEdit?: () => void;
  quote: string | null;
  clearQuote: () => void;
  images: SelectedImage[];
  onPreview: (index: number) => void;
  onRemove: (index: number) => void;
  unsent?: UnsentMessage;
  sendDisabled?: boolean;
  onSendUnsent: () => void;
  onEditUnsent: () => void;
}

/** What stands above the text in the message box. */
export function BoxHead(props: Props) {
  const { draftKey, isEditing, quote, images, unsent } = props;
  return (
    <>
      {props.voicePanel}
      {isEditing ? <EditingBanner onCancel={props.onEndEdit} /> : null}
      {unsent && (
        <UnsentCard
          draftKey={draftKey}
          message={unsent}
          sendDisabled={props.sendDisabled}
          onSend={props.onSendUnsent}
          onEdit={props.onEditUnsent}
        />
      )}
      {quote ? <QuotePill quote={quote} onDismiss={props.clearQuote} /> : null}
      {!unsent && images.length > 0 ? (
        <AttachmentThumbs images={images} draftKey={draftKey} onPreview={props.onPreview} onRemove={props.onRemove} />
      ) : null}
    </>
  );
}
