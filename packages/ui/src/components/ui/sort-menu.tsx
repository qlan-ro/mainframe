import { ArrowUpDown } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

interface Order<Key extends string> {
  key: Key;
  dir: 'asc' | 'desc';
}

interface SortProps<Key extends string> {
  sort: Order<Key>;
  options: readonly (Order<Key> & { label: string })[];
  testId: string;
  onChange: (sort: Order<Key>) => void;
}

function orderId(order: Order<string>) {
  return order.key + '-' + order.dir;
}

export function SortMenu<Key extends string>({ sort, options, testId, onChange }: SortProps<Key>) {
  function choose(id: string) {
    const option = options.find((item) => orderId(item) === id);
    if (option) onChange({ key: option.key, dir: option.dir });
  }
  return (
    <Select value={orderId(sort)} onValueChange={choose}>
      <SelectTrigger
        data-testid={testId}
        size="sm"
        className="max-w-full border-transparent font-medium shadow-none hover:bg-accent dark:bg-transparent dark:hover:bg-accent"
        aria-label="Sort order"
      >
        <ArrowUpDown aria-hidden />
        <SelectValue placeholder="Sort by…" />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={orderId(option)} value={orderId(option)} data-testid={testId + '-' + orderId(option)}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
