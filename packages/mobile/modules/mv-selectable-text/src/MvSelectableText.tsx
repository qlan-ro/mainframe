import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { useMemo, useRef, useState } from 'react';
import { Dimensions, processColor, type StyleProp, type ViewStyle } from 'react-native';
import { FallbackSelectableText } from './FallbackSelectableText';

/** One styled inline run of a block. Styling is pre-resolved in JS; the native view
 *  renders it verbatim (no markdown parsing on the native side).
 *
 *  A block can hold several paragraphs (list items, quote paragraphs, table cells): the
 *  paragraph-level fields below ride on every run of a paragraph, newline run included,
 *  and the paragraph's terminating "\n" is a run like any other. */
export interface SelectableRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  link?: string;
  /** A list bullet or number plus its tab. Drawn in `markerColor`, left out of copied and
   *  quoted text. */
  marker?: boolean;
  /** Display the text upper-cased; copied text keeps the original case. */
  upper?: boolean;
  /** Overrides the view's `color` for this run (a theme color string). */
  color?: string;
  /** Paragraph head indent in points (wrapped lines, and the tab stop after a marker). */
  indent?: number;
  /** Paragraph first-line indent in points. */
  firstIndent?: number;
  /** Space after the paragraph in points. */
  spaceAfter?: number;
}

export interface MvSelectableTextProps {
  runs: SelectableRun[];
  color: string;
  linkColor: string;
  codeColor?: string;
  codeBackground?: string;
  fontSize?: number;
  /** Line height in points (not a multiplier), to match the transcript's fixed leading. */
  lineHeight?: number;
  /** Base font family (code blocks and tables); the system font when omitted. */
  fontFamily?: string;
  /** Color of `marker` runs. Defaults to `color`. */
  markerColor?: string;
  letterSpacing?: number;
  /** False keeps every line unwrapped (code blocks, table rows); the view then reports its
   *  content width as well as its height and the caller sizes it to that width. */
  wrap?: boolean;
  /** Tab stop positions in points, for column-aligned rows. */
  tabStops?: number[];
  style?: StyleProp<ViewStyle>;
  /** Fires when the user picks "Quote" from the native selection callout. */
  onQuote?: (text: string) => void;
  onLinkPress?: (url: string) => void;
  testID?: string;
}

type NativeRun = Omit<SelectableRun, 'color'> & { color?: number | null };

interface NativeProps {
  runs: NativeRun[];
  color: number | null;
  linkColor: number | null;
  codeColor: number | null;
  codeBackground: number | null;
  markerColor: number | null;
  fontSize: number;
  lineHeight: number;
  fontFamily: string;
  letterSpacing: number;
  wrap: boolean;
  tabStops: number[];
  style?: StyleProp<ViewStyle>;
  testID?: string;
  onQuote?: (e: { nativeEvent: { text: string } }) => void;
  onSize?: (e: { nativeEvent: { height: number; width: number } }) => void;
  onLinkPress?: (e: { nativeEvent: { url: string } }) => void;
}

// Expo Go ships without this local module; registering its view there throws at import.
const NativeView = requireOptionalNativeModule('MvSelectableText')
  ? requireNativeView<NativeProps>('MvSelectableText')
  : null;

/** The transcript column sits in a 16px gutter on each side. */
const TRANSCRIPT_GUTTER = 32;

/**
 * A measured block size is a pure function of its runs and type metrics at a given
 * width, so we cache it. FlatList recycles transcript rows on scroll: without a cache a
 * remounting row repaints at the (imperfect) estimate and then bounces to its real height
 * a frame later via `onSize`. Under the list's `maintainVisibleContentPosition` every such
 * bounce re-anchors the viewport — jerking the scroll and dropping an in-progress text
 * selection. Seeding a remount from the cache makes the row paint at its exact height with
 * no bounce. The estimate remains the fallback the first time a block is ever measured
 * (cold open starts with an empty cache, so the original no-overlap behaviour is unchanged).
 *
 * Unwrapped blocks (code, table rows) also cache their content width, which the caller
 * has to apply as the view's width.
 */
const measuredHeights = new Map<string, number>();
const measuredWidths = new Map<string, number>();
const MAX_CACHE = 2000;

/** The geometry-relevant part of a run beyond its text: paragraph layout, marker and case. */
function runKey(run: SelectableRun): string {
  if (!run.indent && !run.firstIndent && !run.spaceAfter && !run.marker && !run.upper) return run.text;
  return `${run.text}\u0001${run.indent ?? 0},${run.firstIndent ?? 0},${run.spaceAfter ?? 0},${run.marker ? 1 : 0}${run.upper ? 1 : 0}`;
}

export function heightCacheKey(
  runs: SelectableRun[],
  fontSize: number,
  lineHeight: number,
  width: number,
  layout = '',
): string {
  // Width and the type metrics pin the geometry; run text is the only content that moves height.
  const text = runs.map(runKey).join('\u0000');
  return `${width}|${fontSize}|${lineHeight}|${text}${layout ? `|${layout}` : ''}`;
}

/** View-level layout inputs that change geometry; empty for a plain wrapping paragraph. */
function layoutSignature(wrap: boolean, fontFamily?: string, tabStops?: number[], letterSpacing?: number): string {
  const parts: string[] = [];
  if (!wrap) parts.push('nowrap');
  if (fontFamily) parts.push(fontFamily);
  if (tabStops?.length) parts.push(`tabs:${tabStops.join(',')}`);
  if (letterSpacing) parts.push(`kern:${letterSpacing}`);
  return parts.join('|');
}

function cacheSize(key: string, height: number, width: number): void {
  if (measuredHeights.size >= MAX_CACHE && !measuredHeights.has(key)) {
    const oldest = measuredHeights.keys().next().value;
    if (oldest !== undefined) {
      measuredHeights.delete(oldest);
      measuredWidths.delete(oldest);
    }
  }
  measuredHeights.set(key, height);
  measuredWidths.set(key, width);
}

/** Test-only: reset the module-level height cache between cases. */
export function __clearHeightCache(): void {
  measuredHeights.clear();
  measuredWidths.clear();
}

/**
 * A cheap pre-layout size guess so the view reserves plausible space on its first
 * paint instead of collapsing to zero. The native `onSize` measurement replaces it a
 * frame later; the estimate only exists to stop a screenful of blocks from stacking
 * on top of each other while they measure (which read as overlapping blocks on chat open).
 * Biased slightly tall — over-reserving settles with a small gap, under-reserving overlaps.
 */
function estimateSize(
  runs: SelectableRun[],
  fontSize: number,
  lineHeight: number,
  wrap: boolean,
): { height: number; width: number } {
  const chars = runs.reduce((total, run) => total + run.text.length, 0);
  if (chars === 0) return { height: lineHeight, width: 0 };
  const hardBreaks = runs.reduce((total, run) => total + (run.text.match(/\n/g)?.length ?? 0), 0);
  if (!wrap) {
    const longest = runs
      .map((run) => run.text)
      .join('')
      .split('\n')
      .reduce((max, line) => Math.max(max, line.length), 0);
    return { height: (hardBreaks + 1) * lineHeight, width: Math.ceil(longest * fontSize * 0.62) };
  }
  const width = Dimensions.get('window').width - TRANSCRIPT_GUTTER;
  const charsPerLine = Math.max(1, Math.floor(width / (fontSize * 0.52)));
  const lines = Math.ceil(chars / charsPerLine) + hardBreaks;
  return { height: Math.max(1, lines) * lineHeight, width: 0 };
}

const RUN_KEYS: (keyof SelectableRun)[] = [
  'text',
  'bold',
  'italic',
  'code',
  'link',
  'marker',
  'upper',
  'color',
  'indent',
  'firstIndent',
  'spaceAfter',
];

/** Field-by-field equality of two run lists; `undefined` and absent fields are the same. */
export function runsEqual(a: SelectableRun[], b: SelectableRun[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((run, i) => RUN_KEYS.every((key) => run[key] === b[i]![key]));
}

/**
 * The markdown mapping builds fresh arrays on every parse, so identical content arrives as a
 * new array. Handing the native view a new array re-sends its props, and a re-applied prop
 * can rebuild the text and drop the reader's selection. Keep returning the previous value
 * until the content really changes.
 */
function useStable<T>(value: T, equal: (a: T, b: T) => boolean): T {
  const previous = useRef(value);
  if (!equal(previous.current, value)) previous.current = value;
  return previous.current;
}

export function useStableRuns(runs: SelectableRun[]): SelectableRun[] {
  return useStable(runs, runsEqual);
}

function numbersEqual(a: number[], b: number[]): boolean {
  return a === b || (a.length === b.length && a.every((n, i) => n === b[i]));
}

const NO_TAB_STOPS: number[] = [];

/** Run colors cross the bridge as processed numbers, like the view-level colors. */
function toNativeRuns(runs: SelectableRun[]): NativeRun[] {
  if (!runs.some((run) => run.color)) return runs as NativeRun[];
  return runs.map((run) =>
    run.color ? { ...run, color: processColor(run.color) as number | null } : run,
  ) as NativeRun[];
}

/**
 * A single natively-selectable transcript block: a paragraph, heading, list, quote, code
 * body or table row. The `UITextView` measures its own size and reports it through
 * `onSize`; we hold that in state so the view sizes to its content inside a normal flex
 * column. Until the first measurement lands we fall back to an estimate so the block never
 * paints at zero height.
 */
export function MvSelectableText({
  runs: incomingRuns,
  color,
  linkColor,
  codeColor,
  codeBackground,
  markerColor,
  fontSize = 15.5,
  lineHeight = 23.5,
  fontFamily,
  letterSpacing = 0,
  wrap = true,
  tabStops: incomingTabStops,
  style,
  onQuote,
  onLinkPress,
  testID,
}: MvSelectableTextProps) {
  const runs = useStableRuns(incomingRuns);
  const tabStops = useStable(incomingTabStops ?? NO_TAB_STOPS, numbersEqual);
  const layout = layoutSignature(wrap, fontFamily, tabStops, letterSpacing);
  // Seed from the cache so a row recycled back into view paints at its exact measured
  // height instead of bouncing estimate→actual under the list's scroll anchor.
  const [size, setSize] = useState<{ height: number; width: number } | null>(() => {
    const key = heightCacheKey(runs, fontSize, lineHeight, Dimensions.get('window').width, layout);
    const height = measuredHeights.get(key);
    return height === undefined ? null : { height, width: measuredWidths.get(key) ?? 0 };
  });
  const estimate = useMemo(() => estimateSize(runs, fontSize, lineHeight, wrap), [runs, fontSize, lineHeight, wrap]);
  const nativeRuns = useMemo(() => toNativeRuns(runs), [runs]);

  if (!NativeView) {
    return (
      <FallbackSelectableText
        {...{
          runs,
          color,
          linkColor,
          codeColor,
          codeBackground,
          markerColor,
          fontSize,
          lineHeight,
          fontFamily,
          style,
          onLinkPress,
          testID,
        }}
      />
    );
  }

  const shown = size ?? estimate;
  return (
    <NativeView
      testID={testID}
      runs={nativeRuns}
      color={processColor(color) as number | null}
      linkColor={processColor(linkColor) as number | null}
      codeColor={processColor(codeColor ?? color) as number | null}
      codeBackground={processColor(codeBackground ?? 'transparent') as number | null}
      markerColor={processColor(markerColor ?? color) as number | null}
      fontSize={fontSize}
      lineHeight={lineHeight}
      // Always sent (empty means the system font) so a recycled view drops a previous block's face.
      fontFamily={fontFamily ?? ''}
      letterSpacing={letterSpacing}
      wrap={wrap}
      tabStops={tabStops}
      onQuote={(e) => onQuote?.(e.nativeEvent.text)}
      onLinkPress={(e) => onLinkPress?.(e.nativeEvent.url)}
      onSize={(e) => {
        const { height } = e.nativeEvent;
        // A wrapping view's width is just its own layout width; only unwrapped blocks need it.
        const width = wrap ? 0 : e.nativeEvent.width;
        cacheSize(heightCacheKey(runs, fontSize, lineHeight, Dimensions.get('window').width, layout), height, width);
        setSize((prev) => (prev && prev.height === height && prev.width === width ? prev : { height, width }));
      }}
      style={[style, wrap ? { height: shown.height } : { height: shown.height, width: shown.width }]}
    />
  );
}
