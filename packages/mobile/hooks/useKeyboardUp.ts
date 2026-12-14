import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';

/** Whether the iOS keyboard is up, switched as it starts to move so a bottom bar can follow it. */
export function useKeyboardUp() {
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardUp(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return keyboardUp;
}
