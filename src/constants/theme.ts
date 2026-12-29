import { Platform } from 'react-native';

// Buttons and cards share these. Add a shade only if none of them will do.
const cream = '#FFF6E5';
const sand = '#F3E6CC';
const lilac = '#CDBFFF';
const violet = '#5B3FD6';
const deepViolet = '#3F2A9E';
const night = '#21145E';
const nightCard = '#3D2A9A';
const nightButton = '#5642B8';
const amber = '#FFB627';
const red = '#96123A';
const pink = '#FFC2C7';

/** Yellow means yes: an answer you've given, or a switch that's on. */
const selected = { selected: amber, selectedText: '#2A1A05' };

// Plans look the same in light and dark mode.
const plan = {
  ...selected,
  text: '#2A1A05',
  textSecondary: '#5C3A05',
  background: amber,
  backgroundElement: cream,
  backgroundSelected: lilac,
  primary: violet,
  primaryText: cream,
  secondary: cream,
  secondaryText: deepViolet,
  danger: red,
  error: red,
};

/**
 * Text and buttons need different colors on the page and on each kind of card, so every
 * surface has a full set. `Card` picks one, and `useTheme` gives it to everything inside.
 */
export const Colors = {
  light: {
    page: {
      ...selected,
      text: cream,
      textSecondary: '#E4DAFF',
      background: violet,
      backgroundElement: deepViolet,
      backgroundSelected: lilac,
      primary: cream,
      primaryText: deepViolet,
      secondary: lilac,
      secondaryText: deepViolet,
      danger: red,
      error: pink,
    },
    card: {
      ...selected,
      text: '#21164A',
      textSecondary: '#5F5488',
      background: cream,
      backgroundElement: sand,
      backgroundSelected: lilac,
      primary: violet,
      primaryText: cream,
      secondary: lilac,
      secondaryText: deepViolet,
      danger: red,
      error: red,
    },
    plan,
  },
  dark: {
    page: {
      ...selected,
      text: cream,
      textSecondary: '#C6BAF2',
      background: night,
      backgroundElement: nightCard,
      backgroundSelected: '#6F59D2',
      primary: cream,
      primaryText: deepViolet,
      secondary: nightButton,
      secondaryText: cream,
      danger: pink,
      error: pink,
    },
    card: {
      ...selected,
      text: cream,
      textSecondary: '#C6BAF2',
      background: nightCard,
      backgroundElement: nightButton,
      backgroundSelected: '#6F59D2',
      primary: cream,
      primaryText: deepViolet,
      secondary: nightButton,
      secondaryText: cream,
      danger: pink,
      error: pink,
    },
    plan,
  },
} as const;

export type Surface = keyof typeof Colors.light;
export type ThemeColor = keyof typeof Colors.light.page;

/** Every other group in the list, in both modes. */
export const AlternateGroup = { background: '#A996FF', text: '#1A1138' };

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
