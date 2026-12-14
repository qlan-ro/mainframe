import React from 'react';

type BaseProps = {
  children?: React.ReactNode;
  testID?: string;
  style?: unknown;
  className?: string;
  numberOfLines?: number;
  onPress?: () => void;
  onLongPress?: () => void;
  maxFontSizeMultiplier?: number;
  [key: string]: unknown;
};

type TextInputProps = {
  testID?: string;
  value?: string;
  onChangeText?: (text: string) => void;
  onSelectionChange?: (e: { nativeEvent: { selection: { start: number; end: number } } }) => void;
  style?: unknown;
  maxLength?: number;
  multiline?: boolean;
  editable?: boolean;
  placeholder?: string;
  autoCapitalize?: string;
  autoCorrect?: boolean;
  keyboardType?: string;
  textContentType?: string;
  maxFontSizeMultiplier?: number;
  accessibilityLabel?: string;
  onSubmitEditing?: () => void;
};

// RN accepts array styles (`style={[a, b]}`) everywhere; the DOM `style` prop needs a
// single merged object.
function flattenStyle(style: unknown): React.CSSProperties {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
  return (style as React.CSSProperties) ?? {};
}

// Tests reach a view's `onLayout` through the element (`(el as LaidOut).onLayout?.(...)`) and may give the
// element native-style `measureLayout` themselves; `ref` yields the element.
export type LaidOut = HTMLElement & {
  onLayout?: (event: unknown) => void;
  measureLayout?: (relativeTo: unknown, onSuccess: (x: number, y: number, w: number, h: number) => void) => void;
};

export const View = ({
  children,
  testID,
  style,
  className,
  accessible,
  accessibilityLabel,
  accessibilityRole,
  accessibilityState,
  importantForAccessibility,
  pointerEvents,
  onLayout,
  ref,
}: BaseProps) => (
  <div
    ref={(node) => {
      if (node) {
        (node as LaidOut).onLayout = onLayout as LaidOut['onLayout'];
        (node as LaidOut).measureLayout ??= () => {};
      }
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as React.MutableRefObject<unknown>).current = node;
    }}
    data-testid={testID}
    style={flattenStyle(style)}
    className={(className as string | undefined) || undefined}
    data-accessible={accessible as boolean | undefined}
    data-accessibility-label={accessibilityLabel as string | undefined}
    data-accessibility-role={accessibilityRole as string | undefined}
    data-accessibility-busy={(accessibilityState as { busy?: boolean } | undefined)?.busy}
    data-important-for-accessibility={importantForAccessibility as string | undefined}
    data-pointer-events={pointerEvents as string | undefined}
  >
    {children}
  </div>
);

export const Text = ({
  children,
  testID,
  style,
  className,
  maxFontSizeMultiplier,
  onPress,
  onLongPress,
}: BaseProps) => (
  <span
    data-testid={testID}
    data-max-font-scale={maxFontSizeMultiplier}
    style={flattenStyle(style)}
    className={className ?? ''}
    onClick={onPress}
    onContextMenu={onLongPress}
  >
    {children}
  </span>
);

// Long press has no DOM equivalent; tests fire `contextMenu` to stand in for it.
export const Pressable = ({
  children,
  testID,
  style,
  onPress,
  onLongPress,
  disabled,
  accessibilityLabel,
  accessibilityRole,
  accessibilityState,
}: BaseProps) => (
  <button
    data-testid={testID}
    aria-label={accessibilityLabel as string | undefined}
    role={accessibilityRole as string | undefined}
    aria-expanded={(accessibilityState as { expanded?: boolean } | undefined)?.expanded}
    style={flattenStyle(style)}
    onClick={onPress}
    onContextMenu={onLongPress}
    disabled={disabled === true}
  >
    {children}
  </button>
);

export const TouchableOpacity = Pressable;

export const Image = ({ source, testID, style }: BaseProps) => (
  <img data-testid={testID} src={(source as { uri?: string } | undefined)?.uri} style={flattenStyle(style)} alt="" />
);

export const StatusBar = Object.assign(() => null, {
  setBarStyle: (_style: string, _animated?: boolean) => undefined,
});

type AppStateListener = (state: string) => void;
const appStateListeners = new Set<AppStateListener>();
// Tests call `AppState.emit(...)` to drive app-state transitions.
export const AppState = {
  currentState: 'active',
  addEventListener: (_event: string, listener: AppStateListener) => {
    appStateListeners.add(listener);
    return { remove: () => appStateListeners.delete(listener) };
  },
  emit: (state: string) => {
    AppState.currentState = state;
    appStateListeners.forEach((listener) => listener(state));
  },
};

// Tests set `AccessibilityInfo.reduceMotion` to drive the reduced-motion setting.
export const AccessibilityInfo = {
  reduceMotion: false,
  isReduceMotionEnabled: async () => AccessibilityInfo.reduceMotion,
  announceForAccessibility: (_message: string) => {},
  addEventListener: (_event: string, _handler: (value: boolean) => void) => ({ remove: () => {} }),
};

export const Modal = ({ children, visible }: BaseProps & { visible?: boolean }) =>
  visible === false ? null : <div>{children}</div>;

export const ScrollView = ({
  children,
  testID,
  style,
  className,
  horizontal,
}: BaseProps & { horizontal?: boolean }) => (
  <div
    data-testid={testID}
    data-horizontal={horizontal ? 'true' : undefined}
    style={flattenStyle(style)}
    className={className ?? ''}
  >
    {children}
  </div>
);

type FlatListProps = BaseProps & {
  data?: unknown[];
  renderItem?: (info: { item: unknown; index: number }) => React.ReactNode;
  keyExtractor?: (item: unknown, index: number) => string;
  ListHeaderComponent?: React.ReactNode;
  ListFooterComponent?: React.ReactNode;
  ref?: React.Ref<unknown>;
};

// Renders every row (no virtualization). `FlatList.lastProps` hands tests the props it last
// rendered with, so they can drive callbacks (`onEndReached`, scroll events); `FlatList.scrolls`
// records imperative scroll requests.
function FlatListImpl(props: FlatListProps) {
  const { data = [], renderItem, keyExtractor, ListHeaderComponent, ListFooterComponent, testID, ref } = props;
  FlatList.lastProps = props;
  React.useImperativeHandle(ref, () => ({
    scrollToIndex: (args: object) => FlatList.scrolls.push({ kind: 'index', ...args }),
    scrollToOffset: (args: object) => FlatList.scrolls.push({ kind: 'offset', ...args }),
    getNativeScrollRef: () => FlatList.scroller,
  }));
  return (
    <div data-testid={testID}>
      {ListHeaderComponent}
      {data.map((item, index) => (
        <div key={keyExtractor ? keyExtractor(item, index) : index}>{renderItem?.({ item, index })}</div>
      ))}
      {ListFooterComponent}
    </div>
  );
}
export const FlatList = Object.assign(FlatListImpl, {
  lastProps: null as FlatListProps | null,
  scrolls: [] as Array<Record<string, unknown>>,
  /** What `getNativeScrollRef()` returns: the node views are measured against. */
  scroller: { name: 'scroller' } as object,
});

// Multiline maps to <textarea> so tests can drive a real selection range: set
// `selectionStart`/`selectionEnd` on the node, then fire `select`.
export const TextInput = React.forwardRef<HTMLTextAreaElement | HTMLInputElement, TextInputProps>(
  (
    {
      testID,
      value,
      onChangeText,
      onSelectionChange,
      style,
      maxLength,
      multiline,
      editable,
      placeholder,
      maxFontSizeMultiplier,
      accessibilityLabel,
      onSubmitEditing,
    },
    ref,
  ) => {
    const shared = {
      'data-testid': testID,
      'aria-label': accessibilityLabel,
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') onSubmitEditing?.();
      },
      'data-max-font-scale': maxFontSizeMultiplier,
      value: value ?? '',
      placeholder,
      readOnly: editable === false,
      maxLength,
      style: flattenStyle(style),
      onChange: (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => onChangeText?.(e.target.value),
      onSelect: (e: React.SyntheticEvent<HTMLTextAreaElement | HTMLInputElement>) =>
        onSelectionChange?.({
          nativeEvent: {
            selection: {
              start: e.currentTarget.selectionStart ?? 0,
              end: e.currentTarget.selectionEnd ?? 0,
            },
          },
        }),
    };
    return multiline ? (
      <textarea ref={ref as React.Ref<HTMLTextAreaElement>} {...shared} />
    ) : (
      <input ref={ref as React.Ref<HTMLInputElement>} {...shared} />
    );
  },
);
TextInput.displayName = 'TextInput';

// `data-keyboard-avoiding` lets tests find where the screen lifts above the keyboard.
export const KeyboardAvoidingView = ({ children, behavior }: BaseProps & { behavior?: string }) => (
  <div data-keyboard-avoiding={behavior ?? 'none'}>{children}</div>
);

export type KeyboardEvent = { endCoordinates: { height: number; screenY: number } };
type KeyboardListener = (event: KeyboardEvent) => void;
const keyboardListeners = new Set<{ event: string; handler: KeyboardListener }>();
// Tests call `Keyboard.emit('keyboardWillShow', { endCoordinates: ... })` to raise the keyboard.
export const Keyboard = {
  dismiss: () => {},
  addListener: (event: string, handler: KeyboardListener) => {
    const entry = { event, handler };
    keyboardListeners.add(entry);
    return { remove: () => keyboardListeners.delete(entry) };
  },
  emit: (event: string, payload: KeyboardEvent = { endCoordinates: { height: 0, screenY: 0 } }) =>
    keyboardListeners.forEach((entry) => entry.event === event && entry.handler(payload)),
};

export const StyleSheet = {
  create: <T extends object>(styles: T): T => styles,
  flatten: flattenStyle,
};

export const useWindowDimensions = () => ({ width: 390, height: 844, scale: 3, fontScale: 1 });

export const Dimensions = { get: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }) };

export const Platform = { OS: 'ios', select: (obj: Record<string, unknown>) => obj.ios ?? obj.default };

// Tests spy on `Alert.alert` to see what the user was told.
export const Alert = { alert: (_title: string, _message?: string) => {} };

export const Share = { share: async () => ({ action: 'sharedAction' }) };

export const Linking = { openURL: async (_url: string) => undefined };
