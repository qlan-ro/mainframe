import React from 'react';
import { FlatList, type BaseProps } from './vitest.rn-mock';

type SectionListProps = BaseProps & {
  sections: { data: unknown[] }[];
  renderItem: (info: { item: unknown; index: number; section: object }) => React.ReactNode;
  renderSectionHeader?: (info: { section: object }) => React.ReactNode;
  ListFooterComponent?: React.ReactNode;
  ref?: React.Ref<unknown>;
};
// Records its scroll requests in `FlatList.scrolls`.
export function SectionList({ sections, renderItem, renderSectionHeader, testID, ref, ...props }: SectionListProps) {
  React.useImperativeHandle(ref, () => ({
    getScrollResponder: () => ({ scrollTo: (args: object) => FlatList.scrolls.push({ kind: 'results', ...args }) }),
  }));
  return (
    <div data-testid={testID}>
      {sections.map((section, at) => (
        <div key={at}>
          {renderSectionHeader?.({ section })}
          {section.data.map((item, index) => (
            <div key={index}>{renderItem({ item, index, section })}</div>
          ))}
        </div>
      ))}
      {props.ListFooterComponent}
    </div>
  );
}
