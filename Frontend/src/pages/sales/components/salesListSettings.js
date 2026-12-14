import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'matri-sales-list-settings-v1';

// عروض الأعمدة بالبكسل النسبي (تتحول إلى نسب مئوية داخل الجدول مثل الكاشير السريع)
export const DEFAULT_COLUMN_WIDTHS = {
  serial: 44,
  code: 92,
  item: 220,
  packaging: 100,
  price: 110,
  quantity: 110,
  total: 110,
  notes: 130,
  actions: 84,
};

export const COLUMN_LIMITS = {
  serial: [34, 100],
  code: [60, 200],
  item: [120, 460],
  packaging: [78, 230],
  price: [82, 230],
  quantity: [82, 220],
  total: [82, 230],
  notes: [80, 260],
  actions: [72, 160],
};

export const DEFAULT_SETTINGS = {
  fontSize: 'medium',
  rowSize: 'normal',
  showCode: true,
  showNotes: true,
  columnWidths: DEFAULT_COLUMN_WIDTHS,
};

// أحجام الخط: اسم المادة، خلايا الجدول، الحقول
export const FONT_CLASSES = {
  small: { name: 'text-[11px]', cell: 'text-[11px]', total: 'text-xs', input: 'text-[11px]' },
  medium: { name: 'text-xs', cell: 'text-xs', total: 'text-sm', input: 'text-xs' },
  large: { name: 'text-sm', cell: 'text-sm', total: 'text-base', input: 'text-sm' },
};

// ارتفاع الصفوف والحقول
export const ROW_CLASSES = {
  compact: { pad: '[&>td]:py-1', input: 'h-7' },
  normal: { pad: '[&>td]:py-1.5', input: 'h-8' },
  comfortable: { pad: '[&>td]:py-2.5', input: 'h-10' },
};

const clampWidth = (key, v) => {
  const [min, max] = COLUMN_LIMITS[key];
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : DEFAULT_COLUMN_WIDTHS[key];
};

function load() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const s = JSON.parse(raw);
    const widths = {};
    for (const k of Object.keys(DEFAULT_COLUMN_WIDTHS)) {
      widths[k] = clampWidth(k, s?.columnWidths?.[k] ?? DEFAULT_COLUMN_WIDTHS[k]);
    }
    return {
      fontSize: FONT_CLASSES[s?.fontSize] ? s.fontSize : DEFAULT_SETTINGS.fontSize,
      rowSize: ROW_CLASSES[s?.rowSize] ? s.rowSize : DEFAULT_SETTINGS.rowSize,
      showCode: s?.showCode !== false,
      showNotes: s?.showNotes !== false,
      columnWidths: widths,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useSalesListSettings() {
  const [settings, setSettings] = useState(load);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // تجاهل قيود التخزين
    }
  }, [settings]);

  const patchSetting = useCallback(
    (key, value) => setSettings((cur) => ({ ...cur, [key]: value })),
    []
  );

  const setColumnWidth = useCallback(
    (key, width) =>
      setSettings((cur) => ({
        ...cur,
        columnWidths: { ...cur.columnWidths, [key]: clampWidth(key, width) },
      })),
    []
  );

  const resetColumnWidths = useCallback(
    () => setSettings((cur) => ({ ...cur, columnWidths: DEFAULT_COLUMN_WIDTHS })),
    []
  );

  const resetAll = useCallback(() => setSettings(DEFAULT_SETTINGS), []);

  return { settings, patchSetting, setColumnWidth, resetColumnWidths, resetAll };
}