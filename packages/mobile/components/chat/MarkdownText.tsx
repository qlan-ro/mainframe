import { useMemo } from 'react';
import { View } from 'react-native';
import { Text, MV_MAX_FONT_SCALE_CONTENT } from '../ui/text';
import Markdown, { renderRules } from 'react-native-markdown-display';
import { useColorScheme } from 'nativewind';
import { MV_LIGHT, MV_DARK, MV_MONO, type MVTheme } from '../../theme/tokens';
import { inlineAstToRuns, type MarkdownAstNode } from '../../lib/markdown-inline';
import { flattenBlock, isCoveredByFlattenedAncestor } from '../../lib/markdown-blocks';
import { markdownParser } from '../../lib/markdown-parser';
import { CodeBlock, TableBlock, ThemedSelectable } from './MarkdownBlocks';

function buildStyles(t: MVTheme) {
  return {
    body: { color: t.text, fontSize: 15.5, lineHeight: 23.5, letterSpacing: -0.1 },
    paragraph: { marginTop: 0, marginBottom: 4 },
    heading1: { color: t.text, fontSize: 20, fontWeight: '700' as const, marginTop: 8, marginBottom: 4 },
    heading2: { color: t.text, fontSize: 17, fontWeight: '700' as const, marginTop: 6, marginBottom: 4 },
    heading3: { color: t.text, fontSize: 15.5, fontWeight: '700' as const, marginTop: 4, marginBottom: 2 },
    strong: { color: t.text, fontWeight: '600' as const },
    em: { color: t.text, fontStyle: 'italic' as const },
    link: { color: t.accent, textDecorationLine: 'underline' as const },
    blockquote: {
      backgroundColor: 'transparent',
      borderColor: t.border,
      borderLeftWidth: 2,
      paddingLeft: 12,
      marginLeft: 0,
    },
    code_inline: {
      backgroundColor: t.codeBg,
      color: t.text,
      fontFamily: MV_MONO,
      fontSize: 12.5,
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: 4,
      borderWidth: 0,
    },
    list_item: { flexDirection: 'row' as const, marginVertical: 2 },
    bullet_list: { marginVertical: 2 },
    ordered_list: { marginVertical: 2 },
    bullet_list_icon: { color: t.text3, fontSize: 15, marginRight: 8, marginLeft: 4 },
    ordered_list_icon: { color: t.text3, fontSize: 13, marginRight: 8, marginLeft: 4 },
    hr: { backgroundColor: t.border, height: 0.5, marginVertical: 8 },
    image: { borderRadius: 6 },
  };
}

/** The library rules that render a container's own chrome; used when a list or quote holds
 *  something the native view cannot lay out and its children render separately. */
const defaultRules = renderRules as Record<string, (...args: any[]) => any>;

function buildRules(t: MVTheme) {
  const renderNative = (
    node: MarkdownAstNode & { key: string },
    fontSize: number,
    lineHeight: number,
    style: object,
    bold = false,
  ) => {
    const runs = inlineAstToRuns(node, bold ? { bold: true } : {});
    if (runs.length === 0) return null;
    return (
      <ThemedSelectable
        key={node.key}
        t={t}
        testID="markdown-paragraph"
        runs={runs}
        fontSize={fontSize}
        lineHeight={lineHeight}
        style={style}
      />
    );
  };

  // A whole list or quote is one native view when everything inside can flatten. When it
  // can't (a code fence in a list item, a heading in a quote) the container keeps the
  // library's layout and each paragraph inside is still its own selectable view.
  const listRule = (type: 'bullet_list' | 'ordered_list') => (node: any, children: any, parent: any, styles: any) => {
    if (isCoveredByFlattenedAncestor(parent)) return null;
    const runs = flattenBlock(node);
    if (!runs) return defaultRules[type]!(node, children, parent, styles);
    return (
      <ThemedSelectable
        key={node.key}
        t={t}
        testID="markdown-list"
        runs={runs}
        fontSize={15.5}
        lineHeight={23.5}
        style={{ marginVertical: 2 }}
      />
    );
  };

  return {
    paragraph: (node: any, _children: any, parent: any) =>
      isCoveredByFlattenedAncestor(parent) ? null : renderNative(node, 15.5, 23.5, { marginBottom: 4 }),
    heading1: (node: any) => renderNative(node, 20, 26, { marginTop: 8, marginBottom: 4 }, true),
    heading2: (node: any) => renderNative(node, 17, 23, { marginTop: 6, marginBottom: 4 }, true),
    heading3: (node: any) => renderNative(node, 15.5, 22, { marginTop: 4, marginBottom: 2 }, true),
    bullet_list: listRule('bullet_list'),
    ordered_list: listRule('ordered_list'),
    blockquote: (node: any, children: any, parent: any, styles: any) => {
      if (isCoveredByFlattenedAncestor(parent)) return null;
      const runs = flattenBlock(node);
      if (!runs) return defaultRules.blockquote!(node, children, parent, styles);
      return (
        <View key={node.key} style={styles._VIEW_SAFE_blockquote}>
          <ThemedSelectable t={t} testID="markdown-quote" runs={runs} fontSize={15.5} lineHeight={23.5} />
        </View>
      );
    },
    // The library renders these leaves with its own uncapped Text; the transcript is
    // the app's reading surface, so it scales further than chrome but still stops.
    text: (node: any, _children: any, _parent: any, styles: any, inheritedStyles: any = {}) => (
      <Text key={node.key} style={[inheritedStyles, styles.text]} maxFontSizeMultiplier={MV_MAX_FONT_SCALE_CONTENT}>
        {node.content}
      </Text>
    ),
    // A list item's leading text is a bare textgroup (the library drops the tight-list
    // paragraph). In a list that falls back, that text is its own selectable view; inside a
    // paragraph, heading or table cell the parent builds its runs from the AST instead.
    textgroup: (node: any, children: any, parent: any, styles: any) => {
      const owner = Array.isArray(parent) ? parent[0] : parent;
      if (owner?.type === 'list_item') {
        return isCoveredByFlattenedAncestor(parent) ? null : renderNative(node, 15.5, 23.5, { marginBottom: 0 });
      }
      return (
        <Text key={node.key} style={styles.textgroup} maxFontSizeMultiplier={MV_MAX_FONT_SCALE_CONTENT}>
          {children}
        </Text>
      );
    },
    table: (node: any) => <TableBlock key={node.key} t={t} node={node} />,
    fence: (node: any) => <CodeBlock key={node.key} t={t} language={node.sourceInfo ?? ''} code={node.content ?? ''} />,
    code_block: (node: any) => <CodeBlock key={node.key} t={t} language="" code={node.content ?? ''} />,
  };
}

interface MarkdownTextProps {
  text: string;
}

export function MarkdownText({ text }: MarkdownTextProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  // The theme objects are module constants, so this only rebuilds when the text or the scheme
  // changes. A parent re-render with the same text (a new turn streaming elsewhere in the
  // transcript) then leaves every native block untouched instead of re-sending its props.
  return useMemo(
    () =>
      text.trim() ? (
        <Markdown markdownit={markdownParser} style={buildStyles(t)} rules={buildRules(t)}>
          {text}
        </Markdown>
      ) : null,
    [text, t],
  );
}
