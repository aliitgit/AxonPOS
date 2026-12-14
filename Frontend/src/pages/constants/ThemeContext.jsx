// src/constants/ThemeContext.jsx
import React, { createContext, useContext, useState, useCallback, useMemo, useLayoutEffect } from 'react';
import { themes, DEFAULT_THEME_KEY, THEME_STORAGE_KEY } from './theme';
import { applySystemAppearance, loadCachedAppearance, normalizeAppearance } from '../../utils/applySystemAppearance';

const ThemeContext = createContext(null);

// قراءة آمنة من localStorage (قد يفشل في بعض البيئات)
const readStoredTheme = () => {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return Object.hasOwn(themes, saved) ? saved : DEFAULT_THEME_KEY;
  } catch {
    return DEFAULT_THEME_KEY;
  }
};

export function ThemeProvider({ children }) {
  const [currentThemeKey, setCurrentThemeKey] = useState(readStoredTheme);
  const [appearance, setAppearance] = useState(loadCachedAppearance);

  const theme = themes[currentThemeKey] || themes[DEFAULT_THEME_KEY];

  // toggleTheme()      → يبدّل بين الثيمات بالتناوب
  // toggleTheme('light') → يختار ثيماً محدداً
  const toggleTheme = useCallback((key) => {
    setCurrentThemeKey((prev) => {
      let next = key;
      if (!next || typeof next !== 'string') {
        const keys = Object.keys(themes);
        next = keys[(keys.indexOf(prev) + 1) % keys.length];
      }
      return Object.hasOwn(themes, next) ? next : prev;
    });
  }, []);

  useLayoutEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, currentThemeKey);
    } catch {
      /* تجاهل أخطاء الحفظ */
    }
  }, [currentThemeKey]);

  useLayoutEffect(() => {
    applySystemAppearance(appearance);
  }, [appearance]);

  const updateAppearance = useCallback((settings) => {
    setAppearance(normalizeAppearance(settings));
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
