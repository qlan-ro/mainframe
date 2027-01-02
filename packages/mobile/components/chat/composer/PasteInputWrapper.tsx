import type { ReactElement } from 'react';
import { requireOptionalNativeModule } from 'expo';
import type { PasteEventPayload } from 'expo-paste-input';

type NativeWrapper = typeof import('expo-paste-input').TextInputWrapper;

// Expo Go lacks this custom native module, and importing the library registers its view eagerly.
const NativeTextInputWrapper: NativeWrapper | null = requireOptionalNativeModule('ExpoPasteInput')
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- deferred so Expo Go never evaluates it
    (require('expo-paste-input') as typeof import('expo-paste-input')).TextInputWrapper
  : null;

interface PasteInputWrapperProps {
  onPaste?: (payload: PasteEventPayload) => void;
  children: ReactElement;
}

const ignorePaste = () => {};

/** Routes system Paste in the wrapped input to `onPaste`; renders the input bare where the module is absent. */
export function PasteInputWrapper({ onPaste, children }: PasteInputWrapperProps) {
  if (!NativeTextInputWrapper) return children;
  // The native wrapper also keeps smart punctuation off, so it stays when nothing takes a paste (editing a message).
  return <NativeTextInputWrapper onPaste={onPaste ?? ignorePaste}>{children}</NativeTextInputWrapper>;
}
