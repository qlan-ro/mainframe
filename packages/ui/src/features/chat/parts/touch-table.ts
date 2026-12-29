/** How a table reads on a phone: sentences as one block for each row, numbers as a table. */
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { textOf } from './text-of';

/** The longest cell a phone still shows on one line beside another column. */
const ONE_LINE = 24;
const NUMBER = /^[\s~≈<>≤≥+\-−–±(]*[€$£¥]?\s*\d/;

type Parent = ReactElement<{ children?: ReactNode }>;

const elementsIn = (node: ReactNode): Parent[] =>
  Children.toArray(node).filter((child): child is Parent => isValidElement(child));

const sections = (children: ReactNode) => {
  const [head, ...bodies] = elementsIn(children);
  const headings = elementsIn(elementsIn(head?.props.children)[0]?.props.children).map((cell) => textOf(cell).trim());
  return { head, bodies, headings };
};

export function readsAsBlocks(children: ReactNode): boolean {
  const { bodies } = sections(children);
  const cells = bodies
    .flatMap((body) => elementsIn(body.props.children))
    .flatMap((row) => elementsIn(row.props.children).slice(1))
    .map((cell) => textOf(cell).trim())
    .filter(Boolean);
  const numbers = cells.filter((cell) => cell.length <= ONE_LINE && NUMBER.test(cell)).length;
  return numbers * 2 < cells.length && cells.some((cell) => cell.length > ONE_LINE);
}

/** The same table, with each cell after the first carrying its column's heading. Roles outlive the changed display. */
export function labelledCells(children: ReactNode): ReactNode {
  const { head, bodies, headings } = sections(children);
  const withRole = (role: string, element: Parent, inside?: ReactNode, more?: object) =>
    cloneElement(element as ReactElement<{ role?: string }>, { role, ...more }, inside ?? element.props.children);
  return [
    head && withRole('rowgroup', head),
    ...bodies.map((body) =>
      withRole(
        'rowgroup',
        body,
        elementsIn(body.props.children).map((row) =>
          withRole(
            'row',
            row,
            elementsIn(row.props.children).map((cell, column) =>
              column === 0
                ? withRole('rowheader', cell)
                : withRole('cell', cell, undefined, { 'data-label': headings[column] ?? '' }),
            ),
          ),
        ),
      ),
    ),
  ];
}
