import Svg, { Path } from 'react-native-svg';

/**
 * The FreshHome mark: a house with a leaf inside. The same shapes as the app icon
 * (apps/mobile/scripts/generate-icons.mjs, 512×512 artboard); keep the two in sync.
 */
export const BRAND_HOUSE =
  'M256 96 L432 240 Q444 250 432 262 L410 262 L410 404 Q410 420 394 420 L118 420 Q102 420 102 404 L102 262 L80 262 Q68 250 80 240 Z';
export const BRAND_LEAF = 'M300 236c-74 0-118 42-118 106 0 13 3 24 7 34l-18 18 13 13 18-18c10 5 21 7 34 7 64 0 106-44 106-118v-42h-42z';
export const BRAND_VEIN = 'M196 384c24-37 56-70 95-98';

/** White house and a leaf in `background` (the colour of the tile it sits on), so it reads as a cut-out. */
export function BrandMark({ size, background, color = '#FFFFFF' }: { size: number; background: string; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="56 72 400 372" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={BRAND_HOUSE} fill={color} stroke={color} strokeWidth={18} strokeLinejoin="round" />
      <Path d={BRAND_LEAF} fill={background} />
      <Path d={BRAND_VEIN} stroke={color} strokeWidth={11} strokeLinecap="round" fill="none" />
    </Svg>
  );
}
