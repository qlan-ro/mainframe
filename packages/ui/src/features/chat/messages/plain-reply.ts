import { Children, isValidElement, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';

export function plainReply(markdown: string) {
  return markdownText(Markdown({ children: markdown, remarkPlugins: [remarkGfm, remarkBreaks] })).trim();
}

function markdownText(nodes: ReactNode): string {
  return Children.toArray(nodes)
    .map((node) => {
      if (typeof node === 'string') return node;
      if (!isValidElement<{ children?: ReactNode; alt?: string; start?: number }>(node)) return '';
      if (node.type === 'br') return '\n';
      if (node.type === 'img') return node.props.alt ?? '';
      const { children, start } = node.props;
      if (node.type === 'tr') {
        return Children.toArray(children).map(markdownText).join('\t') + '\n';
      }
      if (node.type === 'ol') return orderedListText(children, start ?? 1);
      return markdownText(children);
    })
    .join('');
}

function orderedListText(children: ReactNode, start: number): string {
  return Children.toArray(children)
    .filter((child) => isValidElement(child) && child.type === 'li')
    .map((item, index) => `${start + index}. ${markdownText(item).trim()}`)
    .join('\n');
}
