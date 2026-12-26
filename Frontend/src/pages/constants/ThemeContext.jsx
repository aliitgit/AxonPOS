// src/constants/ThemeContext.jsx
import React, { createContext, useContext, useState, useCallback, useMemo, useLayoutEffect } from 'react';
import { themes, DEFAULT_THEME_KEY, THEME_STORAGE_KEY } from './theme';
import { applySystemAppearance, loadCachedAppearance, normalizeAppearance } from '../../utils/applySystemAppearance';

const ThemeContext = createContext(null);

// قراءة آمنة من localStorage (قد يفشل في بعض البيئات)
const readStoredTheme = () => {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'system' || Object.hasOwn(themes, saved) ? saved : DEFAULT_THEME_KEY;
  } catch {
    return DEFAULT_THEME_KEY;
  }
};

const localStyle = 'axon:workstation-appearance';
function workstationStyle(settings) {
  try { return JSON.parse(localStorage.getItem(localStyle)) || settings; }
  catch { return settings; }
}

export function ThemeProvider({ children }) {
  const [mode, setCurrentThemeKey] = useState(readStoredTheme);
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const currentThemeKey = mode === 'system' ? (dark ? 'dark' : 'light') : mode;
  useLayoutEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)');
    const change = () => setDark(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  const [appearance, setAppearance] = useState(loadCachedAppearance);

  const theme = themes[currentThemeKey] || themes[DEFAULT_THEME_KEY];

  // toggleTheme()      → يبدّل بين الثيمات بالتناوب
  // toggleTheme('light') → يختار ثيماً محدداً
  const toggleTheme = useCallback((key) => {
    setCurrentThemeKey((prev) => {
      let next = key;
      if (!next || typeof next !== 'string') {
        const keys = Object.keys(themes);
        next = keys[(keys.indexOf(prev === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : prev) + 1) % keys.length];
      }
      return next === 'system' || Object.hasOwn(themes, next) ? next : prev;
    });
  }, []);

  useLayoutEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      /* تجاهل أخطاء الحفظ */
    }
  }, [mode]);

  useLayoutEffect(() => {
    applySystemAppearance(appearance);
  }, [appearance]);

  const updateAppearance = useCallback((settings, source = 'shared') => {
    if (source === 'setup') localStorage.setItem(localStyle, JSON.stringify(normalizeAppearance(settings)));
    if (source === 'edited') localStorage.removeItem(localStyle);
    setAppearance(normalizeAppearance(workstationStyle(settings)));
  }, []);

  const value = useMemo(
    () => ({ theme, currentThemeKey, toggleTheme, themes, updateAppearance }),
    [theme, currentThemeKey, toggleTheme, updateAppearance]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme يجب استخدامه داخل <ThemeProvider>');
  }
  return ctx;
}
