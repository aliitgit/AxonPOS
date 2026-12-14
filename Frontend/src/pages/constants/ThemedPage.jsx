import React from 'react';
import { useTheme } from './ThemeContext';

export default function ThemedPage({ as: Component = 'div', className = '', children }) {
  const { currentThemeKey } = useTheme();

  return (
    <Component
      className={`themed-page themed-surface min-h-full bg-page-background text-page-text ${className}`}
      data-theme={currentThemeKey}
      dir="rtl"
    >
      {children}
    </Component>
  );
}
