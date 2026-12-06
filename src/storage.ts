import type { ThemeName } from './game/constants';

export interface AppSettings {
  highScore: number;
  theme: ThemeName;
  sound: boolean;
}

export const STORAGE_KEY = 'btrsandtris.settings.v1';

function systemTheme(): ThemeName {
  return window.matchMedia?.('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}

export function loadSettings(): AppSettings {
  const fallback: AppSettings = {
    highScore: 0,
    theme: systemTheme(),
    sound: true,
  };

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;

    return {
      highScore:
        typeof parsed.highScore === 'number' && parsed.highScore >= 0
          ? Math.floor(parsed.highScore)
          : 0,
      theme: parsed.theme === 'light' || parsed.theme === 'dark'
        ? parsed.theme
        : fallback.theme,
      sound: typeof parsed.sound === 'boolean' ? parsed.sound : true,
    };
  } catch {
    return fallback;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private browsing modes can deny localStorage; the game still runs.
  }
}
