// src/constants/theme.js
// ملاحظة: يجب كتابة كلاسات Tailwind كاملة كنصوص ثابتة (لا تُبنى بدمج نصوص)
// وإضافة هذا الملف إلى content في tailwind.config.js حتى لا تُحذف الكلاسات.

export const themes = {
  dark: {
    name: 'الداكن الاحترافي',

    // الخلفيات
    bgPrimary: 'bg-[#090d16]',     // خلفية التطبيق العامة
    bgSecondary: 'bg-[#0b101d]',   // السايدبار
    bgHeader: 'bg-[#090d16]',      // الهيدر العلوي
    bgSubBar: 'bg-[#0e1422]',      // الشريط الفرعي تحت الهيدر
    bgMain: 'bg-[#0b101d]',        // منطقة المحتوى الرئيسية
    bgCard: 'bg-[#121a2b]',        // البطاقات
    bgBadge: 'bg-slate-800',       // شارات الاختصارات والعناصر الصغيرة

    // النصوص
    textPrimary: 'text-white',
    textSecondary: 'text-slate-400',
    textCard: 'text-slate-200',    // عناوين البطاقات
    textHeading: 'text-white',     // العناوين الكبيرة

    // الحدود
    border: 'border-slate-800',
    borderCard: 'border-slate-700/60',

    // التمييز
    accent: 'bg-emerald-500 text-slate-950 hover:bg-emerald-400',
    accentSoft: 'bg-emerald-500/15 text-emerald-400',

    // القائمة الجانبية
    navHover: 'hover:bg-slate-800/70 hover:text-white',

    // التفاعل
    cardHover: 'hover:border-emerald-500 hover:shadow-lg hover:shadow-emerald-500/10',
    iconBtn: 'text-slate-400 hover:text-white',
    divider: 'bg-slate-700',

    // 👇 المفاتيح الديناميكية الجديدة للرئيسية والسايدبار
    accentBg: 'bg-indigo-600',
    accentText: 'text-indigo-400',
    accentHover: 'hover:bg-indigo-500/10 hover:text-indigo-400',
    accentShadow: 'shadow-indigo-600/30',

    bgField: 'bg-slate-900',
    bgHover: 'hover:bg-slate-800/70',
    divide: 'divide-slate-800',
    placeholder: 'placeholder:text-slate-400',
    success: 'border-emerald-500/25 bg-emerald-500/15 text-emerald-300',
    danger: 'border-rose-500/25 bg-rose-500/15 text-rose-300',
    textDanger: 'text-rose-300',
    dangerHover: 'hover:border-rose-500/25 hover:bg-rose-500/15 hover:text-rose-300',
    info: 'bg-sky-500/15 text-sky-300',
    avatarRing: 'ring-white/10',
  },

  light: {
    name: 'الفاتح المشرق',

    bgPrimary: 'bg-slate-100',
    bgSecondary: 'bg-white',
    bgHeader: 'bg-slate-900',
    bgSubBar: 'bg-slate-50',
    bgMain: 'bg-[#f8f9fa]',
    bgCard: 'bg-white',
    bgBadge: 'bg-slate-100',

    textPrimary: 'text-slate-900',
    textSecondary: 'text-slate-500',
    textCard: 'text-slate-700',
    textHeading: 'text-slate-800',

    border: 'border-slate-200',
    borderCard: 'border-slate-200',

    accent: 'bg-emerald-600 text-white hover:bg-emerald-700',
    accentSoft: 'bg-emerald-50 text-emerald-600',

    navHover: 'hover:bg-slate-100 hover:text-slate-900',

    cardHover: 'hover:border-emerald-500 hover:shadow-md',
    iconBtn: 'text-slate-500 hover:text-slate-900',
    divider: 'bg-slate-300',

    // 👇 المفاتيح الديناميكية الجديدة للرئيسية والسايدبار
    accentBg: 'bg-indigo-600',
    accentText: 'text-indigo-400',
    accentHover: 'hover:bg-indigo-500/10 hover:text-indigo-400',
    accentShadow: 'shadow-indigo-600/30',

    bgField: 'bg-slate-50',
    bgHover: 'hover:bg-slate-50',
    divide: 'divide-slate-100',
    placeholder: 'placeholder:text-slate-500',
    success: 'border-emerald-100 bg-emerald-50 text-emerald-700',
    danger: 'border-rose-100 bg-rose-50 text-rose-700',
    textDanger: 'text-rose-700',
    dangerHover: 'hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700',
    info: 'bg-sky-50 text-sky-700',
    avatarRing: 'ring-slate-900/10',
  },
};

// الثيم الافتراضي عند عدم وجود قيمة محفوظة
export const DEFAULT_THEME_KEY = 'light';

// مفتاح الحفظ في LocalStorage
export const THEME_STORAGE_KEY = 'casher_theme';

export const DEFAULT_APPEARANCE = {
  font_size: '14px',
  font_family: 'Cairo, Tahoma, sans-serif',
  theme_color: '#0f766e',
};

export const FONT_FAMILIES = {
  'Cairo, Tahoma, sans-serif': 'Cairo',
  'Tajawal, Tahoma, sans-serif': 'Tajawal',
  'IBM Plex Sans Arabic, Tahoma, sans-serif': 'IBM Plex Sans Arabic',
  'Noto Sans Arabic, Tahoma, sans-serif': 'Noto Sans Arabic',
  'Tahoma, sans-serif': 'Tahoma',
  'Arial, sans-serif': 'Arial',
};

export const FONT_SIZES = ['12px', '14px', '16px', '18px'];

export const appearanceClasses = {
  button: 'bg-[var(--theme-color)] text-[color:var(--theme-on-color)] hover:bg-[var(--theme-color-hover)]',
  accentText: 'text-[color:var(--theme-color-text)]',
  accentBorder: 'border-[var(--theme-color-soft)]',
  accent: 'bg-[var(--theme-color-soft)] text-[color:var(--theme-color-text)]',
  selected: 'border-[var(--theme-color)] bg-[var(--theme-color-soft)] text-[color:var(--theme-color-text)]',
  accentHover: 'hover:border-[var(--theme-color)] hover:bg-[var(--theme-color-soft)] hover:text-[color:var(--theme-color-text)]',
  focus: 'focus:border-[var(--theme-color)] focus:ring-4 focus:ring-[var(--theme-color-soft)]',
  checkbox: 'accent-[var(--theme-color)]',
  switchTrack: 'peer-checked:bg-[var(--theme-color)] peer-checked:after:bg-[var(--theme-on-color)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--theme-color-text)] peer-focus-visible:ring-offset-2',
};

// إعدادات الخطوط العامة للنظام
export const fontSettings = {
  family: 'font-sans', // أو خط عربي مخصص مثل 'font-cairo'
  sizes: {
    sm: 'text-xs',
    md: 'text-sm',
    lg: 'text-base',
    xl: 'text-xl',
  },
};
