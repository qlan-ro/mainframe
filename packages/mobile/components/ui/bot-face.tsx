import { SvgXml } from 'react-native-svg';
import { FACE_SVG } from '@qlan-ro/mainframe-client-core/projects/bot-faces';
import type { BotFace as Face } from '@qlan-ro/mainframe-types';

/** A bot, beside its name. */
export function BotFace({ face, size }: { face: Face; size: number }) {
  return <SvgXml testID={`bot-face-${face}`} accessible={false} xml={FACE_SVG[face]} width={size} height={size} />;
}
