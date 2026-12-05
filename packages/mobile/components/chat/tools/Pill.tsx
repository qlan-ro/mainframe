import type { ReactNode } from 'react';
import { View, Pressable } from 'react-native';
import { useRetainedState } from './retained-disclosure';

interface PillProps {
  /** 'default' | 'error' — error renders a red hairline instead of the chip fill */
  variant?: 'default' | 'error';
  /** Content rendered inside the rounded-full pill */
  children: ReactNode;
  /** Optional expandable body shown below the pill on press */
  body?: ReactNode;
  /** Names the pill's item when no enclosing tool call does, so its open state survives scrolling away. */
  retainId?: string;
}

export function Pill({ variant = 'default', children, body, retainId }: PillProps) {
  const [open, setOpen] = useRetainedState('pill', false, retainId);
  const expandable = body != null;
  const isError = variant === 'error';

  return (
    <View className="flex-col items-center gap-2 px-4">
      <Pressable
        testID="mf-pill"
        disabled={!expandable}
        onPress={() => expandable && setOpen((v) => !v)}
        className={`max-w-full flex-row items-center gap-1.5 rounded-full px-3 py-1 ${
          isError ? 'border-hairline border-mv-red/30' : 'bg-mv-chip-bg'
        }`}
      >
        {children}
      </Pressable>
      {expandable && open ? (
        <View className="self-stretch overflow-hidden rounded-r11 border-hairline border-mv-border bg-mv-content">
          <View className="px-[13px] py-2" style={{ maxHeight: 480 }}>
            {body}
          </View>
        </View>
      ) : null}
    </View>
  );
}
