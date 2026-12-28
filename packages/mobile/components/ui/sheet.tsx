import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './text';
import { X } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { createStore, useStore, type StoreApi } from 'zustand';
import { BottomSheetBackdrop, BottomSheetModal, BottomSheetScrollView, BottomSheetView } from '@gorhom/bottom-sheet';
import type { BottomSheetBackdropProps, BottomSheetBackgroundProps } from '@gorhom/bottom-sheet';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';

/** Room left above the sheet for status bar + drag handle when capping dynamic content. */
const CAP_CHROME_HEIGHT = 56;

/** The opening takes about 300 ms. The sheet takes touches after this even if it never reports its arrival. */
const SETTLE_LIMIT_MS = 500;

const ABSOLUTE_FILL = { position: 'absolute', inset: 0 } as const;

interface SheetProps {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  testID?: string;
  /** Non-scrolling or sticky-scrolling chrome, rendered before `children`. */
  header?: ReactNode;
  /** Makes the sheet's root a `BottomSheetScrollView` so overflowing content scrolls. */
  scroll?: boolean;
  /** Remounts the scroll root on change — resets scroll position and re-measures (drill-down hosts). */
  contentKey?: string | number;
  /** Renders as a sibling after the body, outside its scroll/measure box (e.g. an anchored menu). */
  overlay?: ReactNode;
  /**
   * Opts out of content-driven sizing for a sheet that nests its own scrollable under
   * non-scrolling chrome (a terminal pane, a fixed list) — dynamic sizing would race with
   * that scrollable's own content-size writer. Value is the single snap point, as before.
   */
  fixedHeight?: number;
}

function SheetHandle() {
  return (
    <View className="h-[22px] shrink-0 items-center justify-center rounded-t-r13 bg-mv-window-bg">
      <View className="h-[5px] w-9 rounded-full bg-mv-text-4" />
    </View>
  );
}

function SheetBackground({ style }: BottomSheetBackgroundProps) {
  return <View style={style} className="rounded-t-r13 bg-mv-window-bg" />;
}

/** Whether the sheet has come to rest. Until then the second tap of a double tap must not reach it. */
type Settled = StoreApi<boolean>;

function SheetBackdrop({ settled, ...props }: BottomSheetBackdropProps & { settled: Settled }) {
  const atRest = useStore(settled);
  return (
    <View style={ABSOLUTE_FILL} pointerEvents={atRest ? 'box-none' : 'box-only'}>
      <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} opacity={0.25} pressBehavior="close" />
    </View>
  );
}

/** The modal's portal drops context, and a new backdrop component would remount it: a store reaches it instead. */
function createSheetTouch() {
  const settled: Settled = createStore(() => false);
  return { settled, Backdrop: (props: BottomSheetBackdropProps) => <SheetBackdrop {...props} settled={settled} /> };
}

/** Imperative present/dismiss, guarding the gorhom quirk where dismissing a never-presented modal wedges it. */
function useSheetPresence(visible: boolean, onClose: () => void, settled: Settled) {
  const ref = useRef<BottomSheetModal>(null);
  const presented = useRef(false);

  useEffect(() => {
    if (visible) {
      presented.current = true;
      settled.setState(false, true);
      ref.current?.present();
      const limit = setTimeout(() => settled.setState(true, true), SETTLE_LIMIT_MS);
      return () => clearTimeout(limit);
    }
    if (presented.current) {
      presented.current = false;
      ref.current?.dismiss();
    }
  }, [visible, settled]);

  const handleChange = useCallback((index: number) => index >= 0 && settled.setState(true, true), [settled]);

  // A gesture/backdrop close fires onDismiss while `presented` is still true; clear it here
  // so the resulting visible→false effect doesn't fire a second dismiss() and wedge the modal.
  const handleDismiss = useCallback(() => {
    presented.current = false;
    onClose();
  }, [onClose]);

  return { ref, handleChange, handleDismiss };
}

function useSheetSizing(fixedHeight: number | undefined) {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const snapPoints = useMemo(() => (fixedHeight !== undefined ? [fixedHeight] : undefined), [fixedHeight]);
  const maxDynamicContentSize = windowHeight - insets.top - CAP_CHROME_HEIGHT;
  // Dynamic sizing loses the old fixed height's slack that used to clear the home indicator,
  // so content-sized sheets pad for it explicitly; fixed-height sheets keep the flat value.
  const bottomPadding = fixedHeight !== undefined ? 30 : Math.max(30, insets.bottom + 8);
  return { snapPoints, maxDynamicContentSize, bottomPadding };
}

interface SheetBodyProps {
  testID?: string;
  header?: ReactNode;
  scroll?: boolean;
  contentKey?: string | number;
  fixedHeight?: number;
  bottomPadding: number;
  atRest: boolean;
  children: ReactNode;
}

function SheetBody({
  testID,
  header,
  scroll,
  contentKey,
  fixedHeight,
  bottomPadding,
  atRest,
  children,
}: SheetBodyProps) {
  const pointerEvents = atRest ? 'auto' : 'none';
  if (scroll) {
    return (
      <BottomSheetScrollView
        keyboardShouldPersistTaps="handled"
        key={contentKey}
        testID={testID}
        pointerEvents={pointerEvents}
        stickyHeaderIndices={header ? [0] : undefined}
        contentContainerStyle={{ paddingBottom: bottomPadding }}
      >
        {header ? <View className="bg-mv-window-bg">{header}</View> : null}
        {children}
      </BottomSheetScrollView>
    );
  }
  return (
    <BottomSheetView
      testID={testID}
      pointerEvents={pointerEvents}
      style={{ flex: fixedHeight !== undefined ? 1 : undefined, paddingBottom: bottomPadding }}
    >
      {header}
      {children}
    </BottomSheetView>
  );
}

/**
 * Portals through `BottomSheetModalProvider` (mounted in the root layout). An inline
 * `BottomSheet` is confined to its screen, so it renders *under* the floating tab bar —
 * which is a sibling of `TabSlot` and therefore always paints last.
 */
export function Sheet({
  visible,
  onClose,
  children,
  testID = 'sheet',
  header,
  scroll,
  contentKey,
  overlay,
  fixedHeight,
}: SheetProps) {
  const [{ settled, Backdrop }] = useState(createSheetTouch);
  const atRest = useStore(settled);
  const { ref, handleChange, handleDismiss } = useSheetPresence(visible, onClose, settled);
  const { snapPoints, maxDynamicContentSize, bottomPadding } = useSheetSizing(fixedHeight);

  return (
    <BottomSheetModal
      ref={ref}
      index={0}
      snapPoints={snapPoints}
      enableDynamicSizing={fixedHeight === undefined}
      maxDynamicContentSize={fixedHeight === undefined ? maxDynamicContentSize : undefined}
      accessible={false}
      enablePanDownToClose
      onChange={handleChange}
      onDismiss={handleDismiss}
      backdropComponent={Backdrop}
      handleComponent={SheetHandle}
      backgroundComponent={SheetBackground}
    >
      <SheetBody
        testID={testID}
        header={header}
        scroll={scroll}
        contentKey={contentKey}
        fixedHeight={fixedHeight}
        bottomPadding={bottomPadding}
        atRest={atRest}
      >
        {children}
      </SheetBody>
      {overlay ? (
        <View style={ABSOLUTE_FILL} pointerEvents={atRest ? 'box-none' : 'none'}>
          {overlay}
        </View>
      ) : null}
    </BottomSheetModal>
  );
}

interface SheetTitleProps {
  title: string;
  oneLine?: boolean;
  action?: ReactNode;
  onClose?: () => void;
  testID?: string;
}

export function SheetTitle({ title, oneLine, action, onClose, testID = 'sheet-title' }: SheetTitleProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <View className="flex-row items-center justify-between px-5 pb-2.5 pt-0.5">
      <Text
        accessibilityRole="header"
        numberOfLines={oneLine ? 1 : undefined}
        className="min-w-0 shrink text-mv-20 font-semibold text-mv-text"
        style={{ letterSpacing: -0.3 }}
      >
        {title}
      </Text>
      {action ?? (
        <Pressable
          testID={`${testID}-close`}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          className="h-11 w-11 items-center justify-center"
        >
          <X size={15} color={t.text3} />
        </Pressable>
      )}
    </View>
  );
}
