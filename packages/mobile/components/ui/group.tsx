import type { ReactNode } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from './text';
import { useUniwind } from 'uniwind';
import { ChevronRight } from 'lucide-react-native';
import { MV_LIGHT, MV_DARK, MV_MONO } from '../../theme/tokens';
import { Toggle } from './toggle';

interface GroupProps {
  header?: string;
  footer?: string;
  children: ReactNode;
  testID?: string;
}

export function Group({ header, footer, children, testID = 'group' }: GroupProps) {
  return (
    <View testID={testID} className="mx-4 mb-[22px]">
      {header ? (
        <Text
          testID={`${testID}-header`}
          className="px-4 pb-[7px] text-mv-13 uppercase text-mv-text-3"
          style={{ letterSpacing: 0.03 * 13 }}
        >
          {header}
        </Text>
      ) : null}
      <View className="overflow-hidden rounded-xl border-hairline border-mv-border bg-mv-content">{children}</View>
      {footer ? (
        <Text testID={`${testID}-footer`} className="px-4 pt-[7px] text-mv-13 text-mv-text-3">
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

export function Divider({ inset = 16 }: { inset?: number }) {
  return <View className="h-hairline bg-mv-border" style={{ marginLeft: inset }} />;
}

interface GroupRowProps {
  label: string;
  /** At the end of the row, before its switch or arrow. */
  value?: string;
  mono?: boolean;
  danger?: boolean;
  chevron?: boolean;
  toggle?: boolean;
  toggleValue?: boolean;
  toggleDisabled?: boolean;
  onToggleChange?: (value: boolean) => void;
  onPress?: () => void;
  last?: boolean;
  testID?: string;
}

export function GroupRow({
  label,
  value,
  mono,
  danger,
  chevron,
  toggle,
  toggleValue,
  toggleDisabled,
  onToggleChange,
  onPress,
  last,
  testID = 'group-row',
}: GroupRowProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  const Container = onPress ? Pressable : View;

  return (
    <>
      <Container
        testID={testID}
        accessibilityRole={onPress ? 'button' : undefined}
        onPress={onPress}
        className="min-h-11 flex-row items-center justify-between px-4 py-[11px]"
      >
        <Text className={`min-w-0 shrink pr-2 text-mv-16 ${danger ? 'text-mv-red' : 'text-mv-text'}`}>{label}</Text>
        {toggle ? (
          <View className="flex-row items-center gap-2.5">
            {value ? <Text className="text-mv-13 text-mv-text-3">{value}</Text> : null}
            <Toggle
              testID={`${testID}-toggle`}
              label={label}
              value={!!toggleValue}
              disabled={toggleDisabled}
              onValueChange={onToggleChange}
            />
          </View>
        ) : value || chevron ? (
          <View className="max-w-[190px] flex-row items-center gap-1.5">
            {value ? (
              <Text
                numberOfLines={1}
                className={`text-mv-text-3 ${mono ? 'text-mv-12' : 'text-mv-15'}`}
                style={mono ? { fontFamily: MV_MONO } : undefined}
              >
                {value}
              </Text>
            ) : null}
            {chevron ? <ChevronRight size={14} color={t.text4} /> : null}
          </View>
        ) : null}
      </Container>
      {!last ? <Divider /> : null}
    </>
  );
}
