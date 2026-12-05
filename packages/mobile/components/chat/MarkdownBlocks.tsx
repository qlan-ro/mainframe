import { ScrollView, View, TouchableOpacity } from 'react-native';
import { Copy } from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { Text } from '../ui/text';
import { MV_MONO, type MVTheme } from '../../theme/tokens';
import { openLink } from '../../lib/copy';
import { setComposerQuote } from '../../store/composer-quote';
import { MvSelectableText, type MvSelectableTextProps } from '../../modules/mv-selectable-text';
import { planTable, type TablePlan } from '../../lib/markdown-blocks';
import type { MarkdownAstNode } from '../../lib/markdown-inline';

type ThemedSelectableProps = Omit<MvSelectableTextProps, 'color' | 'linkColor'> & { t: MVTheme; color?: string };

/** The native selectable view wired to the transcript theme, Quote and link handling. */
export function ThemedSelectable({ t, color, ...props }: ThemedSelectableProps) {
  return (
    <MvSelectableText
      color={color ?? t.text}
      linkColor={t.accent}
      codeColor={t.text}
      codeBackground={t.codeBg}
      markerColor={t.text3}
      onQuote={setComposerQuote}
      onLinkPress={(url) => void openLink(url)}
      {...props}
    />
  );
}

interface CodeBlockProps {
  t: MVTheme;
  language: string;
  code: string;
}

/**
 * A fenced or indented code block. The body is one native selectable view inside the
 * horizontal scroll view: it reports its unwrapped width, so panning scrolls the block and
 * a long press selects. The copy button (only with a language header) copies the whole block.
 */
export function CodeBlock({ t, language, code }: CodeBlockProps) {
  const body = code.replace(/\n$/, '');
  return (
    <View
      style={{
        backgroundColor: t.termBg,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: t.border,
        marginVertical: 4,
        overflow: 'hidden',
      }}
    >
      {language ? (
        <>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingHorizontal: 14,
              paddingVertical: 8,
            }}
          >
            <Text style={{ color: t.termCmt, fontFamily: MV_MONO, fontSize: 11, letterSpacing: 0.5 }}>{language}</Text>
            <TouchableOpacity
              testID="markdown-copy-code"
              onPress={() => {
                Clipboard.setStringAsync(code).catch((err) => {
                  console.warn('[MarkdownText] copy failed', err);
                });
              }}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Copy code"
            >
              <Copy color={t.termCmt} size={14} />
            </TouchableOpacity>
          </View>
          <View style={{ height: 0.5, backgroundColor: t.border }} />
        </>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ padding: 14 }}>
          <ThemedSelectable
            t={t}
            testID="markdown-code"
            runs={body ? [{ text: body }] : []}
            color={t.termFg}
            fontFamily={MV_MONO}
            fontSize={12}
            lineHeight={19}
            wrap={false}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const ROW_PADDING_VERTICAL = 8;

function TableRow({
  t,
  plan,
  runs,
  header,
}: {
  t: MVTheme;
  plan: TablePlan;
  runs: TablePlan['rows'][number]['runs'];
  header: boolean;
}) {
  return (
    <View style={{ width: plan.width, paddingVertical: ROW_PADDING_VERTICAL }}>
      <ThemedSelectable
        t={t}
        testID={header ? 'markdown-table-header' : 'markdown-table-row'}
        runs={runs}
        color={header ? t.termCmt : t.termFg}
        fontFamily={MV_MONO}
        fontSize={header ? 11 : 12}
        lineHeight={header ? 14 : 16}
        letterSpacing={header ? 0.8 : 0}
        tabStops={plan.tabStops}
        wrap={false}
      />
    </View>
  );
}

/**
 * A table: one native selectable view per row (not per cell), cells aligned by tab stops, so
 * a selection runs across a row's cells and copies tab-separated. The grid chrome (header
 * fill, row hairlines, border) stays in React Native around the rows.
 */
export function TableBlock({ t, node }: { t: MVTheme; node: MarkdownAstNode }) {
  const plan = planTable(node, { headerColor: t.termCmt, firstColumnColor: t.termCyan });
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 4 }}>
      <View
        style={{
          borderRadius: 6,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.termBg,
          overflow: 'hidden',
        }}
      >
        {plan.header && (
          <View style={{ backgroundColor: t.chipBg }}>
            <TableRow t={t} plan={plan} runs={plan.header.runs} header />
          </View>
        )}
        {plan.rows.map((row, i) => (
          <View key={i}>
            <View style={{ height: 0.5, backgroundColor: t.border }} />
            <TableRow t={t} plan={plan} runs={row.runs} header={false} />
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
