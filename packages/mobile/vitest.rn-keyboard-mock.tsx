import React from 'react';

// `data-keyboard-avoiding` lets tests find where the screen lifts above the keyboard.
export const KeyboardAvoidingView = ({
  children,
  behavior,
  style,
}: {
  children?: React.ReactNode;
  behavior?: string;
  style?: React.CSSProperties;
}) => (
  <div data-keyboard-avoiding={behavior ?? 'none'} style={style}>
    {children}
  </div>
);

export type KeyboardEvent = { endCoordinates: { height: number; screenY: number } };
type KeyboardListener = (event: KeyboardEvent) => void;
const keyboardListeners = new Set<{ event: string; handler: KeyboardListener }>();
// Tests call `Keyboard.emit('keyboardWillShow', { endCoordinates: ... })` to raise the keyboard.
export const Keyboard = {
  isVisible: () => false,
  dismiss: () => {},
  addListener: (event: string, handler: KeyboardListener) => {
    const entry = { event, handler };
    keyboardListeners.add(entry);
    return { remove: () => keyboardListeners.delete(entry) };
  },
  emit: (event: string, payload: KeyboardEvent = { endCoordinates: { height: 0, screenY: 0 } }) =>
    keyboardListeners.forEach((entry) => entry.event === event && entry.handler(payload)),
};
