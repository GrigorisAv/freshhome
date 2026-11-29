import { createContext, type PropsWithChildren, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { usePreferences } from '@/state/preferences';
import { darkPalette, elevation, lightPalette, type Palette, radius, space, touch, typography } from './tokens';

export interface Theme {
  scheme: 'light' | 'dark';
  colors: Palette;
  space: typeof space;
  radius: typeof radius;
  touch: typeof touch;
  typography: typeof typography;
  elevation: (level?: 1 | 2) => ReturnType<typeof elevation>;
}

const ThemeContext = createContext<Theme | null>(null);

export function AppThemeProvider({ children }: PropsWithChildren) {
  const system = useColorScheme();
  const preference = usePreferences((s) => s.appearance);
  const scheme: 'light' | 'dark' = preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;

  const theme = useMemo<Theme>(() => {
    const colors = scheme === 'dark' ? darkPalette : lightPalette;
    return { scheme, colors, space, radius, touch, typography, elevation: (level = 1) => elevation(colors, scheme, level) };
  }, [scheme]);

  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const t = useContext(ThemeContext);
  if (!t) throw new Error('useTheme must be used inside AppThemeProvider');
  return t;
}
