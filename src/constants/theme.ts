import { Platform } from 'react-native';

const cream = '#FFF6E5';
const violet = '#5B3FD6';
const amber = '#FFB627';

// Plans look the same in light and dark mode.
const plan = {
  text: '#2A1A05',
  textSecondary: '#5C3A05',
  background: amber,
  backgroundElement: '#FFD584',
  backgroundSelected: '#FFE3AD',
  primary: violet,
  primaryText: '#FFFFFF',
  secondary: '#FFD584',
  secondaryText: '#2A1A05',
  danger: '#7D0F31',
  error: '#7D0F31',
};

/**
 * Text and buttons need different colors on the page and on each kind of card, so every
 * surface has a full set. `Card` picks one, and `useTheme` gives it to everything inside.
 */
export const Colors = {
  light: {
    page: {
      text: cream,
      textSecondary: '#E4DAFF',
      background: violet,
      backgroundElement: '#4529B8',
      backgroundSelected: '#CDBFFF',
      primary: cream,
      primaryText: '#3F2A9E',
      secondary: '#CDBFFF',
      secondaryText: '#3F2A9E',
      danger: '#96123A',
      error: '#FFD3D6',
    },
    card: {
      text: '#21164A',
      textSecondary: '#5F5488',
      background: cream,
      backgroundElement: '#F3E6CC',
      backgroundSelected: '#CDBFFF',
      primary: violet,
      primaryText: '#FFFFFF',
      secondary: '#E4DAFF',
      secondaryText: '#3F2A9E',
      danger: '#96123A',
      error: '#B3123F',
    },
    plan,
  },
  dark: {
    page: {
      text: cream,
      textSecondary: '#C6BAF2',
      background: '#21145E',
      backgroundElement: '#3D2A9A',
      backgroundSelected: '#6F59D2',
      primary: cream,
      primaryText: '#3F2A9E',
      secondary: '#5642B8',
      secondaryText: cream,
      danger: '#FFC2C7',
      error: '#FFA9B0',
    },
    card: {
      text: cream,
      textSecondary: '#C6BAF2',
      background: '#3D2A9A',
      backgroundElement: '#4D39AE',
      backgroundSelected: '#6F59D2',
      primary: cream,
      primaryText: '#21145E',
      secondary: '#5642B8',
      secondaryText: cream,
      danger: '#FFC2C7',
      error: '#FFC2C7',
    },
    plan,
  },
} as const;

export type Surface = keyof typeof Colors.light;
export type ThemeColor = keyof typeof Colors.light.page;

/** Every other group in the list, in both modes. */
export const AlternateGroup = { background: '#A996FF', text: '#1A1138' };

/** For switches and other small touches of the brand yellow. */
export const Amber = amber;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
