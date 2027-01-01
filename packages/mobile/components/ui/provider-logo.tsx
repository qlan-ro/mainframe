import Svg, { Path, Polyline } from 'react-native-svg';

// Brand marks per `VProviderLogo` (mv0-kit): each adapter shows its provider's
// own glyph on the tinted tile, so Claude ≠ Codex at a glance. 24×24 viewBox.
const OPENAI_BLOSSOM =
  'M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997z';

const GEMINI_SPARK =
  'M12 2c0 5.523-4.477 10-10 10 5.523 0 10 4.477 10 10 0-5.523 4.477-10 10-10-5.523 0-10-4.477-10-10z';

const GROK_MARK =
  'M9.54 15.08L17.05 9.53C17.42 9.25 17.95 9.36 18.12 9.78C19.05 12.01 18.63 14.69 16.8 16.53C14.96 18.37 12.4 18.77 10.07 17.85L7.52 19.04C11.18 21.54 15.62 20.92 18.4 18.14C20.6 15.93 21.28 12.93 20.65 10.22L20.65 10.22C19.73 6.24 20.88 4.65 23.24 1.39C23.3 1.31 23.35 1.24 23.41 1.16L20.3 4.27V4.26L9.54 15.08M7.99 16.43C5.37 13.91 5.82 10.02 8.06 7.78C9.72 6.12 12.43 5.45 14.8 6.44L17.35 5.26C16.89 4.93 16.3 4.58 15.63 4.32C12.58 3.07 8.93 3.69 6.45 6.17C4.07 8.56 3.32 12.23 4.6 15.36C5.57 17.7 3.99 19.36 2.4 21.03C1.84 21.62 1.27 22.22 0.82 22.84L7.99 16.43';

const FILLED_MARKS: Record<string, string> = { codex: OPENAI_BLOSSOM, gemini: GEMINI_SPARK, grok: GROK_MARK };

const CLAUDE_BLADE_COUNT = 12;

interface ProviderLogoProps {
  adapter: string;
  size?: number;
  color: string;
}

export function ProviderLogo({ adapter, size = 20, color }: ProviderLogoProps) {
  if (adapter === 'opencode') {
    // No wordmark glyph — a clean code chevron reads "opencode" unambiguously.
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color}>
        <Polyline
          points="8.5 7.5 3.5 12 8.5 16.5"
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Polyline
          points="15.5 7.5 20.5 12 15.5 16.5"
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  const filled = FILLED_MARKS[adapter];
  if (filled) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d={filled} fill={color} fillRule="evenodd" />
      </Svg>
    );
  }
  // Claude spark (also the unknown-adapter fallback) — a radial burst of
  // tapered blades: the product logo, built from rotated blades so it stays
  // crisp at any size.
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {Array.from({ length: CLAUDE_BLADE_COUNT }, (_, i) => (
        <Path
          key={i}
          transform={`rotate(${(i / CLAUDE_BLADE_COUNT) * 360} 12 12)`}
          d="M12 2.4 L13 8.4 Q12 9 11 8.4 Z"
          fill={color}
        />
      ))}
    </Svg>
  );
}
