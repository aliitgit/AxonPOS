import { DEFAULT_APPEARANCE } from '../pages/constants/theme.js';

const APPEARANCE_CACHE_KEY = 'system_appearance_cache_v1';

function normalizeHex(color) {
  const c = String(color || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c : DEFAULT_APPEARANCE.theme_color;
}

export function normalizeAppearance(settings) {
  const size = String(settings?.font_size || '').trim();
  const family = String(settings?.font_family || '').trim();

  return {
    font_size: /^\d+(?:\.\d+)?(?:px|rem)$/i.test(size) && parseFloat(size) > 0
      ? size
      : DEFAULT_APPEARANCE.font_size,
    font_family: family || DEFAULT_APPEARANCE.font_family,
    theme_color: normalizeHex(settings?.theme_color),
  };
}

export function applySystemAppearance(appearance) {
  const root = document.documentElement;
  const { font_size, font_family, theme_color } = appearance;
  const channels = theme_color.slice(1).match(/../g).map((channel) => parseInt(channel, 16) / 255);
  const [r, g, b] = channels.map((channel) => (
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  ));
  const lightAccent = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179;

  root.style.setProperty('--app-font-size', font_size);
  root.style.setProperty('--app-font-family', font_family);
  root.style.setProperty('--theme-color', theme_color);
  root.style.setProperty('--theme-on-color', lightAccent ? '#000' : '#fff');
  root.style.setProperty('--theme-color-hover', `color-mix(in srgb, ${theme_color} 88%, ${lightAccent ? 'white' : 'black'})`);
  root.style.setProperty('--theme-color-soft', `color-mix(in srgb, ${theme_color} 14%, transparent)`);

  try {
    localStorage.setItem(APPEARANCE_CACHE_KEY, JSON.stringify(appearance));
  } catch {
    // تجاهل أخطاء التخزين المحلي
  }
}

export function loadCachedAppearance() {
  try {
    const raw = localStorage.getItem(APPEARANCE_CACHE_KEY);
    return raw ? normalizeAppearance(JSON.parse(raw)) : DEFAULT_APPEARANCE;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}
