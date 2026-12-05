import type { ReactNode } from 'react';
import { View, Pressable } from 'react-native';
import { CopyButton } from '../CopyButton';
import { useRetainedState } from './retained-disclosure';

interface CollapsibleToolCardProps {
  /** 'primary' for file/command cards, 'compact' for read/search/metadata cards */
  variant?: 'primary' | 'compact';
  /** Outer wrapper className override — defaults to standard rounded card */
  wrapperClassName?: string;
  /** Disable toggling (e.g. PlanCard with no result) */
  disabled?: boolean;
  /** Start expanded */
  defaultOpen?: boolean;
  /**
   * Hide the toggle visual hint. Desktop shows Maximize2/Minimize2 icons;
   * mobile has no icon by default. This prop exists for contract parity so
   * shared card builders (Plan C) can pass it without platform guards.
   */
  hideToggle?: boolean;
  /** Status dot rendered at the start of the header row (parity with desktop) */
  statusDot?: ReactNode;
  /** Header content (icon + label text) */
  header: ReactNode;
  /** Trailing-slot content (status badges, action buttons) */
  trailing?: ReactNode;
  /** Always-visible secondary line shown below the header row */
  subHeader?: ReactNode;
  /** Body shown only when expanded */
  children?: ReactNode;
  /** Adds a copy control to the header while the card is open — the card's output as plain text. */
  copyText?: string;
  /** Render the body edge-to-edge with no card padding — for panes that supply their own inset (terminal output) */
  bodyFlush?: boolean;
}

export function CollapsibleToolCard({
  variant = 'primary',
  wrapperClassName,
  disabled,
  defaultOpen = false,
  statusDot,
  header,
  trailing,
  subHeader,
  children,
  copyText,
  bodyFlush = false,
}: CollapsibleToolCardProps) {
  const [open, setOpen] = useRetainedState('card', defaultOpen);
  const isPrimary = variant === 'primary';

  return (
    <View className={wrapperClassName ?? 'overflow-hidden rounded-r11 border-hairline border-mv-border bg-mv-content'}>
      <Pressable
        testID="mf-tool-card-header"
        onPress={() => !disabled && setOpen((v) => !v)}
        className={`flex-row items-center gap-[9px] px-[13px] ${isPrimary ? 'py-2.5' : 'py-2'}`}
      >
        {statusDot}
        <View className="flex-row items-center gap-[9px] flex-1 min-w-0">{header}</View>
        {open && copyText ? (
          <CopyButton text={copyText} variant="icon" label="Copy output" testID="mf-tool-card-copy" />
        ) : null}
        {trailing}
      </Pressable>
      {subHeader ? <View className="px-[13px] pb-2">{subHeader}</View> : null}
      {open && children ? (
        <View>
          <View className="h-hairline bg-mv-border" />
          {bodyFlush ? children : <View className="px-[13px] py-2">{children}</View>}
        </View>
      ) : null}
    </View>
  );
}
