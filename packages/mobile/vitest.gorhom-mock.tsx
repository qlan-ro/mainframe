import React from 'react';
import { touchGate } from './vitest.touch-gate';

type Props = {
  children?: React.ReactNode;
  testID?: string;
  index?: number;
  [key: string]: unknown;
};

export interface BottomSheetModalHandle {
  present: () => void;
  dismiss: () => void;
}

/** A presented sheet reports its arrival at once. While `held`, it is still sliding in until `arrive()`. */
export const sheetMotion = {
  held: false,
  moving: new Set<() => void>(),
  arrive() {
    const reports = [...sheetMotion.moving];
    sheetMotion.moving.clear();
    reports.forEach((report) => report());
  },
};

const CloseSheet = React.createContext(() => {});

/**
 * `Sheet` drives the real modal imperatively (`present()`/`dismiss()`), so the mock
 * has to keep that handle — rendering children unconditionally would make every
 * closed sheet's content visible to queries.
 *
 * It also reproduces the one gorhom quirk this component exists to avoid: calling
 * `dismiss()` on a never-presented modal wedges its status permanently, so every
 * later `present()` is silently swallowed. A test that flips visible false→true
 * only passes if `Sheet` refuses to dismiss what it never opened.
 */
export const BottomSheetModal = React.forwardRef<BottomSheetModalHandle, Props>(
  (
    { children, index, enableDynamicSizing, maxDynamicContentSize, snapPoints, onChange, onDismiss, backdropComponent },
    ref,
  ) => {
    const [presented, setPresented] = React.useState(false);
    const wedged = React.useRef(false);
    React.useImperativeHandle(ref, () => ({
      present: () => {
        if (!wedged.current) setPresented(true);
      },
      dismiss: () => {
        if (!presented) wedged.current = true;
        setPresented(false);
      },
    }));
    const report = React.useRef(() => {});
    report.current = () => (onChange as ((index: number) => void) | undefined)?.(0);
    React.useEffect(() => {
      if (!presented) return;
      const arrived = () => report.current();
      if (!sheetMotion.held) return arrived();
      sheetMotion.moving.add(arrived);
      return () => void sheetMotion.moving.delete(arrived);
    }, [presented]);
    const close = () => {
      setPresented(false);
      (onDismiss as (() => void) | undefined)?.();
    };
    const Backdrop = backdropComponent as React.ComponentType | undefined;
    if (!presented) return null;
    return (
      <div
        data-testid="bottomsheet"
        data-index={String(index)}
        data-dynamic-sizing={enableDynamicSizing === false ? 'false' : 'true'}
        data-max-dynamic-content-size={maxDynamicContentSize !== undefined ? String(maxDynamicContentSize) : undefined}
        data-snap-points={snapPoints !== undefined ? JSON.stringify(snapPoints) : undefined}
      >
        <CloseSheet.Provider value={close}>
          {Backdrop && <Backdrop />}
          {children as React.ReactNode}
        </CloseSheet.Provider>
      </div>
    );
  },
);
BottomSheetModal.displayName = 'BottomSheetModal';

export const BottomSheetBackdrop = () => (
  <div data-testid="bottomsheet-backdrop" onClick={React.useContext(CloseSheet)} />
);

export const BottomSheetView = ({ children, testID, pointerEvents }: Props) => (
  <div data-testid={testID} {...touchGate(pointerEvents)}>
    {children}
  </div>
);

/** Stand-in for the real scrollable: records the sizing-relevant props the contract cares about. */
export const BottomSheetScrollView = React.forwardRef<HTMLDivElement, Props>(
  ({ children, testID, horizontal, stickyHeaderIndices, pointerEvents }, ref) => (
    <div
      ref={ref}
      data-testid={testID}
      data-horizontal={horizontal ? 'true' : undefined}
      data-sticky={Array.isArray(stickyHeaderIndices) ? JSON.stringify(stickyHeaderIndices) : undefined}
      {...touchGate(pointerEvents)}
    >
      {children as React.ReactNode}
    </div>
  ),
);
BottomSheetScrollView.displayName = 'BottomSheetScrollView';

export const BottomSheetModalProvider = ({ children }: Props) => <>{children}</>;

export const BottomSheetTextInput = React.forwardRef<HTMLInputElement, Props>(
  ({ testID, value, onChangeText, onSubmitEditing, maxLength }, ref) => (
    <input
      ref={ref}
      data-testid={testID}
      value={(value as string) ?? ''}
      onChange={(e) => (onChangeText as ((t: string) => void) | undefined)?.(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && typeof onSubmitEditing === 'function') onSubmitEditing();
      }}
      maxLength={maxLength as number | undefined}
    />
  ),
);
BottomSheetTextInput.displayName = 'BottomSheetTextInput';

export type BottomSheetBackdropProps = Record<string, unknown>;
