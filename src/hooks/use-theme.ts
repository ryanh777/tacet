import { createContext, use } from 'react';

import { Colors, type Surface } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

/** What the components inside are drawn on. Set by `Card`. */
export const SurfaceContext = createContext<Surface>('page');

/** The colors for the current surface, or for the one you name. */
export function useTheme(surface?: Surface) {
  const scheme = useColorScheme();
  const current = use(SurfaceContext);
  return Colors[scheme === 'dark' ? 'dark' : 'light'][surface ?? current];
}
