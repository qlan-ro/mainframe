import { useState, type ReactNode } from 'react';
import { View, type TextProps } from 'react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Text } from './text';

type Props = TextProps & { children: ReactNode; fill?: boolean; surface?: 'content' | 'raised' | 'card' };

export function FadingName({ children, fill, surface = 'content', ...props }: Props) {
  const { theme } = useUniwind();
  const color = (theme === 'dark' ? MV_DARK : MV_LIGHT)[surface];
  const [width, setWidth] = useState(0);
  const [length, setLength] = useState(0);
  return (
    <View
      style={{ flex: fill ? 1 : undefined, minWidth: 0, flexDirection: 'row', overflow: 'hidden' }}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      <Text
        {...props}
        style={[props.style, { width: '200%' }]}
        numberOfLines={1}
        onTextLayout={({ nativeEvent }) => setLength(nativeEvent.lines[0]?.width ?? 0)}
      >
        {children}
      </Text>
      {width > 0 && length > width && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            right: 0,
            width: 24,
            experimental_backgroundImage: `linear-gradient(to right, ${color}00, ${color})`,
          }}
        />
      )}
    </View>
  );
}
