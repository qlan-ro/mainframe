import { createContext, useContext, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';

const Docked = createContext(false);

/**
 * Lifts its children above the iOS keyboard. KeyboardAvoidingView compares its parent-relative
 * frame with the keyboard's screen position, so mount the outermost dock directly under the
 * screen; a dock inside another one leaves the lifting to it.
 */
export function KeyboardDock({ children }: { children: ReactNode }) {
  const docked = useContext(Docked);
  if (docked) return <>{children}</>;
  return (
    <Docked.Provider value>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>{children}</KeyboardAvoidingView>
    </Docked.Provider>
  );
}
