import { usePageData } from '../constants/pageRefresh';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ThemedPage from '../constants/ThemedPage';
import VersionPanel from './VersionPanel';
import PrintingSettings from './printing/PrintingSettings';
import {
  Settings,
  Save,
  RotateCcw,
  Building2,
  Phone,
  MapPin,
  FileText,
  HardDrive,
  CheckCircle2,
  AlertCircle,
  X,
  FolderOpen,
  Image as ImageIcon,
  Upload,
  Trash2,
  Clock,
  ShieldAlert,
  Printer,
  Database,
  Palette,
  Info,
} from 'lucide-react';

import {
  getSystemSettings,
  updateSystemSettings,
  updateSystemAppearance,
  pickBackupFolder,
  runBackupNow,
} from '../../api/settings/systemSettingsApi';
import { useTheme } from '../constants/ThemeContext';
import { DEFAULT_APPEARANCE, DEFAULT_THEME_KEY, FONT_FAMILIES, FONT_SIZES, themes } from '../constants/theme';
import { normalizeAppearance } from '../../utils/applySystemAppearance';

/* ───────────────────────────── ثوابت ───────────────────────────── */

const DEFAULT_BACKUP = {
  auto_backup: true,
  interval_hours: 24,
  keep_last: 10,
  include_files: false,
  remind_on_exit: true,
};

const DEFAULT_PRINT = {
  paper: 'a4',
  show_logo: true,
  show_banner: true,
  show_phone: true,
  show_address: true,
};

const PAPER_OPTIONS = [
  { id: 'a4', label: 'A4', hint: 'ورق عادي', width: 'max-w-[430px]' },
  { id: '80mm', label: '80mm', hint: 'طابعة حرارية', width: 'max-w-[290px]' },
  { id: '58mm', label: '58mm', hint: 'طابعة حرارية صغيرة', width: 'max-w-[220px]' },
];

const EMPTY_FORM = {
  project_name: '',
  phone_primary: '',
  phone_secondary: '',
  location_address: '',
  invoice_header: '',
  invoice_footer: '',
  logo_data: '',
  header_image: '',
  print_settings: { ...DEFAULT_PRINT },
  backup_path: 'C:\\Backups\\POS',
  backup_settings: { ...DEFAULT_BACKUP },
  ...DEFAULT_APPEARANCE,
};

const TABS = [
  {
    id: 'general',
    label: 'بيانات المشروع',
    desc: 'الاسم والتواصل والعنوان',
    icon: Building2,
    fields: ['project_name', 'phone_primary', 'phone_secondary', 'location_address'],
  },
  {
    id: 'invoice',
    label: 'قوالب الفواتير',
    desc: 'نصوص الفاتورة وإعدادات القالب العامة',
    icon: Printer,
    fields: ['invoice_header', 'invoice_footer', 'print_settings'],
  },
  {
    id: 'printing',
    label: 'الطابعات والأجهزة',
    desc: 'طابعات هذا الجهاز والاختبار',
    icon: Printer,
    fields: [],
  },
  {
    id: 'branding',
    label: 'الهيدر والشعار',
    desc: 'صورة الهيدر وشعار المحل',
    icon: ImageIcon,
    fields: ['logo_data', 'header_image'],
  },
  {
    id: 'appearance',
    label: 'المظهر',
    desc: 'الثيم والخط ولون التمييز',
    icon: Palette,
    fields: ['font_family', 'font_size', 'theme_color'],
  },
  {
    id: 'backup',
    label: 'النسخ الاحتياطي',
    desc: 'المسار والجدولة والتنبيه',
    icon: HardDrive,
    fields: ['backup_path', 'backup_settings'],
  },
  {
    id: 'version',
    label: 'حول النظام والإصدار',
    desc: 'حالة الخدمة والتحديثات',
    icon: Info,
    fields: [],
  },
];

const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_FILE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_DATA_LEN = 1_500_000; // الباك إند يقبل حتى 2,000,000

const inputCls =
  'h-10 w-full rounded-lg border border-page-border bg-page-panel px-3 text-sm font-semibold text-page-text outline-none transition placeholder:font-normal placeholder:text-page-muted focus:border-page-accent focus:ring-2 focus:ring-page-accent-soft disabled:bg-page-subtle disabled:text-page-muted';

/* ───────────────────────────── أدوات ───────────────────────────── */

function unwrap(res) {
  return res?.data && !Array.isArray(res.data) ? res.data : res;
}

function parseObject(raw, defaults) {
  if (!raw) return { ...defaults };
  if (typeof raw === 'object') return { ...defaults, ...raw };
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...defaults, ...parsed } : { ...defaults };
  } catch {
    return { ...defaults };
  }
}

function settingsToForm(s = {}) {
  return {
    project_name: s.project_name || '',
    phone_primary: s.phone_primary || '',
    phone_secondary: s.phone_secondary || '',
    location_address: s.location_address || '',
    invoice_header: s.invoice_header || '',
    invoice_footer: s.invoice_footer || '',
    logo_data: s.logo_data || '',
    header_image: s.header_image || '',
    print_settings: parseObject(s.print_settings, DEFAULT_PRINT),
    backup_path: s.backup_path || '',
    backup_settings: parseObject(s.backup_settings, DEFAULT_BACKUP),
    ...normalizeAppearance(s),
  };
}

function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString('ar-IQ', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return d.toISOString();
  }
}

function ageHours(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, (Date.now() - d.getTime()) / 3600000);
}

function relativeAr(iso) {
  const h = ageHours(iso);
  if (h === null) return '';
  if (h < 1) return 'منذ أقل من ساعة';
  if (h < 24) return `منذ ${Math.floor(h)} ساعة`;
  return `منذ ${Math.floor(h / 24)} يوم`;
}

function fileNameOf(path) {
  return String(path || '').split(/[\\/]/).pop();
}

function formatBytes(n) {
  const v = Number(n) || 0;
  if (v <= 0) return '';
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(0)} KB`;
  if (v < 1024 * 1024 * 1024) return `${(v / 1024 / 1024).toFixed(1)} MB`;
  return `${(v / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('الملف ليس صورة صالحة.'));
    img.src = src;
  });
}

// يصغّر الصورة ويضغطها قبل الحفظ حتى لا تتضخم قاعدة البيانات
async function processImage(file, { maxW, maxH, mime, quality, background }) {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error('الصيغة غير مدعومة. استخدم PNG أو JPG أو WebP.');
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    throw new Error('حجم الصورة كبير جداً (الحد الأقصى 5MB).');
  }
  const img = await loadImage(await readFileAsDataURL(file));
  const ratio = Math.min(1, maxW / img.width, maxH / img.height);
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(img, 0, 0, w, h);

  const out = canvas.toDataURL(mime, quality);
  if (out.length > MAX_IMAGE_DATA_LEN) {
    throw new Error('الصورة ما زالت كبيرة بعد الضغط. جرّب صورة أبسط أو أصغر.');
  }
  return out;
}

/* ─────────────────────── مكونات واجهة صغيرة ─────────────────────── */

function Card({ icon: Icon, title, subtitle, children, className = '' }) {
  return (
    <section
      className={`flex flex-col gap-4 rounded-2xl border border-page-border bg-page-panel p-5 shadow-sm ${className}`}
    >
      <div className="flex items-start gap-3 border-b border-page-border pb-3">
        {Icon && (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text">
            <Icon className="h-[18px] w-[18px]" />
          </span>
        )}
        <div>
          <h2 className="text-sm font-extrabold text-page-text">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs leading-relaxed text-page-muted">{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function Field({ label, required, hint, icon: Icon, children }) {
  return (
    <div>
      <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-page-secondary">
        {Icon && <Icon className="h-3.5 w-3.5 text-page-muted" />}
        <span>{label}</span>
        {required && <span className="text-page-danger">*</span>}
      </label>
      {children}
      {hint && <p className="mt-1 text-page-label leading-relaxed text-page-muted">{hint}</p>}
    </div>
  );
}

function Switch({ checked, onChange, label, description, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-xl border border-page-border bg-page-panel px-3.5 py-2.5 text-right transition hover:bg-page-hover disabled:opacity-50"
    >
      <span>
        <span className="block text-xs font-bold text-page-text">{label}</span>
        {description && (
          <span className="mt-0.5 block text-page-label leading-relaxed text-page-muted">
            {description}
          </span>
        )}
      </span>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
          checked ? 'bg-page-accent' : 'bg-page-border'
        }`}
        aria-hidden="true"
      >
        <span
          className={`absolute h-4 w-4 rounded-full bg-page-panel shadow transition-all ${
            checked ? 'right-[18px]' : 'right-0.5'
          }`}
        />
      </span>
    </button>
  );
}

function ImageUploader({ label, hint, value, onChange, onError, options, previewClass, emptyText }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleFile = async (file) => {
    if (!file || busy) return;
    setBusy(true);
    try {
      onChange(await processImage(file, options));
    } catch (err) {
      onError(err.message || 'تعذر معالجة الصورة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-xs font-bold text-page-secondary">{label}</span>
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="flex items-center gap-1 text-page-label font-bold text-page-danger hover:text-page-danger"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>إزالة الصورة</span>
          </button>
        )}
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
        className={`flex items-center justify-center overflow-hidden rounded-xl border-2 border-dashed transition ${
          dragging ? 'border-page-accent bg-page-accent-soft' : 'border-page-border bg-page-subtle'
        } ${previewClass}`}
      >
        {value ? (
          <img src={value} alt={label} className="h-full w-full object-contain" />
        ) : (
          <div className="flex flex-col items-center gap-1.5 px-4 text-center text-page-muted">
            <ImageIcon className="h-8 w-8" />
            <span className="text-xs font-bold">{emptyText}</span>
            <span className="text-page-label">اسحب الصورة هنا أو اضغط اختيار</span>
          </div>
        )}
      </div>

      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="flex h-9 items-center gap-1.5 rounded-lg border border-page-border bg-page-panel px-3 text-xs font-bold text-page-secondary hover:bg-page-hover disabled:opacity-50"
        >
          <Upload className="h-4 w-4 text-page-accent-text" />
          <span>{busy ? 'جارٍ المعالجة...' : value ? 'تغيير الصورة' : 'اختيار صورة'}</span>
        </button>
        <span className="text-page-label text-page-muted">{hint}</span>
        <input
          ref={inputRef}
          type="file"
          accept={ALLOWED_IMAGE_TYPES.join(',')}
          className="hidden"
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
    </div>
  );
}

// معاينة حيّة لشكل ترويسة الفاتورة
function InvoicePreview({ form }) {
  const p = form.print_settings;
  const paper = PAPER_OPTIONS.find((x) => x.id === p.paper) || PAPER_OPTIONS[0];
  const compact = p.paper !== 'a4';
  const showBanner = p.show_banner && form.header_image;
  const showLogo = p.show_logo && form.logo_data && !showBanner;

  return (
    <div
      className={`mx-auto w-full ${paper.width} rounded-lg border border-slate-300 bg-white p-4 text-slate-800 shadow-md`}
    >
      {showBanner && (
        <img src={form.header_image} alt="" className="mb-3 w-full rounded object-contain" />
      )}

      <div className="flex flex-col items-center gap-1 text-center">
        {showLogo && <img src={form.logo_data} alt="" className="mb-1 h-12 object-contain" />}
        <div className={`font-black ${compact ? 'text-sm' : 'text-base'}`}>
          {form.project_name || 'اسم المشروع'}
        </div>
        {p.show_phone && (form.phone_primary || form.phone_secondary) && (
          <div className="tabular-nums text-[11px] text-slate-600" dir="ltr">
            {[form.phone_primary, form.phone_secondary].filter(Boolean).join(' - ')}
          </div>
        )}
        {p.show_address && form.location_address && (
          <div className="text-[11px] text-slate-600">{form.location_address}</div>
        )}
        {form.invoice_header && (
          <div className="mt-1 whitespace-pre-line text-[11px] leading-relaxed text-slate-700">
            {form.invoice_header}
          </div>
        )}
      </div>

      <div className="my-3 border-t border-dashed border-slate-300" />

      <div className="space-y-1.5">
        {[70, 55, 80].map((w) => (
          <div key={w} className="flex items-center justify-between gap-2">
            <span className="h-2 rounded bg-slate-200" style={{ width: `${w}%` }} />
            <span className="h-2 w-8 rounded bg-slate-200" />
          </div>
        ))}
      </div>

      <div className="my-3 border-t border-dashed border-slate-300" />

      <div className="flex items-center justify-between text-xs font-black">
        <span>الإجمالي</span>
        <span className="tabular-nums">0,000</span>
      </div>

      {form.invoice_footer && (
        <div className="mt-3 whitespace-pre-line border-t border-slate-200 pt-2 text-center text-[11px] text-slate-600">
          {form.invoice_footer}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────────── الصفحة ───────────────────────────── */

export default function SettingsPage() {
  const { currentThemeKey, toggleTheme, updateAppearance } = useTheme();
  const [pendingThemeKey, setPendingThemeKey] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [initialForm, setInitialForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);
  const [activeTab, setActiveTab] = useState('general');
  const [printingVisited, setPrintingVisited] = useState(false);
  useEffect(() => {
    if (activeTab === 'printing') setPrintingVisited(true);
  }, [activeTab]);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [backupRunning, setBackupRunning] = useState(false);
  const [lastBackup, setLastBackup] = useState({ at: '', file: '', size: 0 });

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    window.clearTimeout(window.__settingsToastTimer);
    window.__settingsToastTimer = window.setTimeout(() => setToast(null), 5000);
  }, []);

  usePageData(async (current, background) => {
    if (background && (saving || backupRunning)) {
      showToast('انتظر اكتمال الحفظ أو النسخ الاحتياطي.', 'error');
      return false;
    }
    if (!background) setLoading(true);
    try {
      const res = unwrap(await getSystemSettings());
      if (!current()) return;
      if (res?.success === false) {
        throw new Error(res?.message || 'تعذر تحميل الإعدادات.');
      }
      const s = res?.settings || {};
      const next = settingsToForm(s);
      setForm((draft) => {
        if (!background) return next;
        const merged = { ...next };
        for (const key of Object.keys(draft)) {
          if (JSON.stringify(draft[key]) !== JSON.stringify(initialForm[key])) {
            merged[key] = draft[key];
          }
        }
        return merged;
      });
      setInitialForm(next);
      setLastBackup({ at: s.last_backup_at || '', file: s.last_backup_file || '', size: 0 });
    } catch (e) {
      if (!current()) return;
      if (background) throw e;
      showToast(e.message || 'تعذر تحميل إعدادات النظام.', 'error');
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  const updateField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const updateBackupField = (key, value) =>
    setForm((prev) => ({ ...prev, backup_settings: { ...prev.backup_settings, [key]: value } }));

  const updatePrintField = (key, value) =>
    setForm((prev) => ({ ...prev, print_settings: { ...prev.print_settings, [key]: value } }));

  // التبويبات التي تحتوي تعديلات غير محفوظة
  const dirtyByTab = useMemo(() => {
    const map = {};
    TABS.forEach((t) => {
      map[t.id] = t.fields.some(
        (k) => JSON.stringify(form[k]) !== JSON.stringify(initialForm[k])
      );
    });
    return map;
  }, [form, initialForm]);

  const themeChanged = pendingThemeKey !== null && pendingThemeKey !== currentThemeKey;
  const appearanceChanged = themeChanged || dirtyByTab.appearance;
  const otherChanges = TABS.some(({ id }) => id !== 'appearance' && dirtyByTab[id]);
  const isDirty = appearanceChanged || otherChanges;
  const saveAppearanceOnly = appearanceChanged && (activeTab === 'appearance' || !otherChanges);
  const appearanceIsDefault = (pendingThemeKey ?? currentThemeKey) === DEFAULT_THEME_KEY
    && Object.entries(DEFAULT_APPEARANCE).every(([key, value]) => form[key] === value);
  const backupPathDirty = form.backup_path.trim() !== initialForm.backup_path.trim();

  const validate = () => {
    const phoneRe = /^[+0-9\s-]{7,20}$/;
    if (!form.project_name.trim()) {
      return { tab: 'general', message: 'اسم المشروع مطلوب.' };
    }
    if (form.phone_primary.trim() && !phoneRe.test(form.phone_primary.trim())) {
      return { tab: 'general', message: 'رقم الهاتف الأساسي غير صالح.' };
    }
    if (form.phone_secondary.trim() && !phoneRe.test(form.phone_secondary.trim())) {
      return { tab: 'general', message: 'رقم الهاتف الثانوي غير صالح.' };
    }
    const b = form.backup_settings;
    if (b.auto_backup && !form.backup_path.trim()) {
      return { tab: 'backup', message: 'حدد مسار حفظ النسخ الاحتياطية لتفعيل النسخ التلقائي.' };
    }
    const interval = Number(b.interval_hours);
    if (!Number.isFinite(interval) || interval < 1 || interval > 720) {
      return { tab: 'backup', message: 'تكرار النسخ يجب أن يكون بين 1 و 720 ساعة.' };
    }
    const keep = Number(b.keep_last);
    if (!Number.isFinite(keep) || keep < 1 || keep > 200) {
      return { tab: 'backup', message: 'عدد النسخ المحتفظ بها يجب أن يكون بين 1 و 200.' };
    }
    return null;
  };

  const handleSave = async (e) => {
    e?.preventDefault?.();
    if (saving || loading || !isDirty || activeTab === 'printing') return;

    if (saveAppearanceOnly) {
      setSaving(true);
      try {
        if (dirtyByTab.appearance) {
          const appearance = normalizeAppearance(form);
          const res = unwrap(await updateSystemAppearance(appearance));
          if (!res?.success) throw new Error(res?.message || 'تعذر حفظ المظهر.');
          setInitialForm((previous) => ({ ...previous, ...appearance }));
          updateAppearance(appearance, 'edited');
        }
        if (themeChanged) toggleTheme(pendingThemeKey);
        setPendingThemeKey(null);
        showToast(otherChanges
          ? 'تم حفظ المظهر فقط. بقية التعديلات لم تُحفظ بعد.'
          : 'تم حفظ المظهر بنجاح.');
      } catch (err) {
        showToast(err.message || 'تعذر حفظ المظهر.', 'error');
      } finally {
        setSaving(false);
      }
      return;
    }

    const problem = validate();
    if (problem) {
      setActiveTab(problem.tab);
      showToast(problem.message, 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        project_name: form.project_name.trim(),
        phone_primary: form.phone_primary.trim(),
        phone_secondary: form.phone_secondary.trim(),
        location_address: form.location_address.trim(),
        invoice_header: form.invoice_header,
        invoice_footer: form.invoice_footer.trim(),
        logo_data: form.logo_data,
        header_image: form.header_image,
        print_settings: {
          paper: PAPER_OPTIONS.some((x) => x.id === form.print_settings.paper)
            ? form.print_settings.paper
            : 'a4',
          show_logo: Boolean(form.print_settings.show_logo),
          show_banner: Boolean(form.print_settings.show_banner),
          show_phone: Boolean(form.print_settings.show_phone),
          show_address: Boolean(form.print_settings.show_address),
        },
        backup_path: form.backup_path.trim(),
        backup_settings: {
          ...form.backup_settings,
          auto_backup: Boolean(form.backup_settings.auto_backup),
          interval_hours: Math.max(1, Number(form.backup_settings.interval_hours) || 24),
          keep_last: Math.max(1, Number(form.backup_settings.keep_last) || 10),
          include_files: Boolean(form.backup_settings.include_files),
          remind_on_exit: Boolean(form.backup_settings.remind_on_exit),
        },
        font_size: form.font_size,
        font_family: form.font_family,
        theme_color: form.theme_color,
      };

      const res = unwrap(await updateSystemSettings(payload));
      if (res?.success === false) {
        throw new Error(res?.message || 'فشل حفظ الإعدادات.');
      }

      const saved = res?.settings ? settingsToForm(res.settings) : { ...form, ...payload };
      setForm(saved);
      setInitialForm(saved);
      updateAppearance(saved, dirtyByTab.appearance ? 'edited' : 'shared');
      if (themeChanged) toggleTheme(pendingThemeKey);
      setPendingThemeKey(null);

      // إعلام الهيدر بالشعار/الاسم/إعدادات النسخ الجديدة
      window.dispatchEvent(
        new CustomEvent('system-settings-updated', {
          detail: { logo_data: saved.logo_data, project_name: saved.project_name },
        })
      );

      showToast(res?.message || 'تم حفظ الإعدادات بنجاح.');
    } catch (err) {
      showToast(err.message || 'حدث خطأ أثناء حفظ الإعدادات.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Ctrl+S للحفظ
  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (activeTab !== 'printing') saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTab]);

  const handleReset = () => {
    setForm(initialForm);
    setPendingThemeKey(null);
    showToast('تم التراجع عن التعديلات غير المحفوظة.');
  };

  const restoreDefaultAppearance = () => {
    setPendingThemeKey(DEFAULT_THEME_KEY);
    setForm((previous) => ({ ...previous, ...DEFAULT_APPEARANCE }));
  };

  const handleBrowseBackupPath = async () => {
    if (pickingFolder || loading || saving) return;

    // دعم Electron أو Tauri إن كان التطبيق شغالاً كـ Desktop Wrapper
    if (window.electronAPI?.selectFolder) {
      setPickingFolder(true);
      try {
        const folderPath = await window.electronAPI.selectFolder();
        if (folderPath) {
          updateField('backup_path', folderPath);
          showToast('تم تحديد مسار النسخ الاحتياطي.');
        }
      } catch {
        showToast('تعذر فتح نافذة اختيار المجلد.', 'error');
      } finally {
        setPickingFolder(false);
      }
      return;
    }

    if (window.__TAURI__?.dialog?.open) {
      setPickingFolder(true);
      try {
        const selected = await window.__TAURI__.dialog.open({
          directory: true,
          multiple: false,
          defaultPath: form.backup_path || undefined,
        });
        if (typeof selected === 'string' && selected) {
          updateField('backup_path', selected);
          showToast('تم تحديد مسار النسخ الاحتياطي.');
        }
      } catch {
        showToast('تعذر فتح نافذة اختيار المجلد.', 'error');
      } finally {
        setPickingFolder(false);
      }
      return;
    }

    // فتح نافذة الويندوز الحقيقية عبر Go Backend وإرجاع المسار الفعلي
    setPickingFolder(true);
    try {
      const res = unwrap(await pickBackupFolder(form.backup_path));
      if (res?.success === false) {
        throw new Error(res?.message || 'تعذر فتح نافذة اختيار المجلد.');
      }
      if (!res?.cancelled && res?.path) {
        updateField('backup_path', res.path);
        showToast(`تم تحديد المسار: ${res.path}`);
      }
    } catch (err) {
      showToast(err.message || 'تعذر جلب مسار المجلد.', 'error');
    } finally {
      setPickingFolder(false);
    }
  };

  const handleBackupNow = async () => {
    if (backupRunning || saving || loading) return;
    if (backupPathDirty) {
      showToast('احفظ مسار النسخ الاحتياطي أولاً ثم أعد المحاولة.', 'error');
      return;
    }
    if (!form.backup_path.trim()) {
      showToast('حدد مسار حفظ النسخ الاحتياطية أولاً.', 'error');
      return;
    }

    setBackupRunning(true);
    try {
      const res = unwrap(await runBackupNow());
      if (res?.success === false) {
        throw new Error(res?.message || 'فشل النسخ الاحتياطي.');
      }
      setLastBackup({
        at: res?.last_backup_at || new Date().toISOString(),
        file: res?.path || res?.file || '',
        size: res?.size_bytes || 0,
      });
      showToast(`تم إنشاء النسخة: ${res?.file || ''}`);
    } catch (err) {
      showToast(err.message || 'فشل النسخ الاحتياطي.', 'error');
    } finally {
      setBackupRunning(false);
    }
  };

  const lastBackupAge = ageHours(lastBackup.at);
  const backupStale =
    lastBackupAge === null || lastBackupAge > Math.max(24, Number(form.backup_settings.interval_hours) || 24);

  /* ─────────────────────────── محتوى التبويبات ─────────────────────────── */

  const renderGeneral = () => (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Card
        icon={Building2}
        title="هوية المشروع"
        subtitle="تظهر في الفواتير والقوائم المطبوعة وفي شاشات النظام."
      >
        <Field label="اسم المشروع / المحل" required>
          <input
            type="text"
            value={form.project_name}
            onChange={(e) => updateField('project_name', e.target.value)}
            placeholder="مثال: شركة النور للتجارة العامة"
            className={inputCls}
          />
        </Field>
        <Field label="الموقع / العنوان" icon={MapPin}>
          <input
            type="text"
            value={form.location_address}
            onChange={(e) => updateField('location_address', e.target.value)}
            placeholder="المدينة - المنطقة - أقرب نقطة دالة"
            className={inputCls}
          />
        </Field>
      </Card>

      <Card icon={Phone} title="أرقام التواصل" subtitle="تُطبع أسفل اسم المشروع في الفاتورة.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="الهاتف الأساسي" icon={Phone}>
            <input
              type="text"
              dir="ltr"
              value={form.phone_primary}
              onChange={(e) => updateField('phone_primary', e.target.value)}
              placeholder="07xxxxxxxxx"
              className={`${inputCls} text-right`}
            />
          </Field>
          <Field label="الهاتف الثانوي" icon={Phone}>
            <input
              type="text"
              dir="ltr"
              value={form.phone_secondary}
              onChange={(e) => updateField('phone_secondary', e.target.value)}
              placeholder="07xxxxxxxxx"
              className={`${inputCls} text-right`}
            />
          </Field>
        </div>
      </Card>
    </div>
  );

  const renderInvoice = () => (
    <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-4">
        <Card
          icon={FileText}
          title="نصوص الفاتورة"
          subtitle="الترويسة تظهر أعلى الفاتورة، والتذييل أسفلها."
        >
          <Field label="النص أعلى الفاتورة (الترويسة)">
            <textarea
              rows={4}
              value={form.invoice_header}
              onChange={(e) => updateField('invoice_header', e.target.value)}
              placeholder="عبارة ترويجية أو تفاصيل النشاط التجاري..."
              className="w-full resize-none rounded-lg border border-page-border p-3 text-sm leading-relaxed text-page-text outline-none transition focus:border-page-accent focus:ring-2 focus:ring-page-accent-soft"
            />
          </Field>
          <Field
            label="النص أسفل الفاتورة (التذييل)"
            hint="مثال: شكراً لتعاملكم معنا — البضاعة المباعة لا ترد ولا تستبدل بعد 3 أيام."
          >
            <textarea
              rows={3}
              maxLength={500}
              value={form.invoice_footer}
              onChange={(e) => updateField('invoice_footer', e.target.value)}
              className="w-full resize-none rounded-lg border border-page-border p-3 text-sm leading-relaxed text-page-text outline-none transition focus:border-page-accent focus:ring-2 focus:ring-page-accent-soft"
            />
          </Field>
        </Card>

        <Card icon={Printer} title="الطباعة" subtitle="حجم الورق وما يظهر في الترويسة.">
          <div className="grid grid-cols-3 gap-2">
            {PAPER_OPTIONS.map((opt) => {
              const active = form.print_settings.paper === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updatePrintField('paper', opt.id)}
                  className={`rounded-xl border px-3 py-2.5 text-center transition ${
                    active
                      ? 'border-page-accent bg-page-accent-soft text-page-accent-text ring-2 ring-page-accent/20'
                      : 'border-page-border bg-page-panel text-page-secondary hover:bg-page-hover'
                  }`}
                >
                  <span className="block text-sm font-black">{opt.label}</span>
                  <span className="block text-page-label text-page-muted">{opt.hint}</span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Switch
              checked={form.print_settings.show_banner}
              onChange={(v) => updatePrintField('show_banner', v)}
              label="إظهار صورة الهيدر"
            />
            <Switch
              checked={form.print_settings.show_logo}
              onChange={(v) => updatePrintField('show_logo', v)}
              label="إظهار الشعار"
              description="عند عدم وجود صورة هيدر"
            />
            <Switch
              checked={form.print_settings.show_phone}
              onChange={(v) => updatePrintField('show_phone', v)}
              label="إظهار أرقام الهاتف"
            />
            <Switch
              checked={form.print_settings.show_address}
              onChange={(v) => updatePrintField('show_address', v)}
              label="إظهار العنوان"
            />
          </div>
        </Card>
      </div>

      <Card icon={FileText} title="معاينة الفاتورة" subtitle="تتحدث مباشرة أثناء التعديل.">
        <div className="rounded-xl bg-page-subtle p-4">
          <InvoicePreview form={form} />
        </div>
      </Card>
    </div>
  );

  const renderBranding = () => (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card
        icon={ImageIcon}
        title="صورة الهيدر (البانر)"
        subtitle="صورة عريضة تُطبع أعلى الفاتورة بدل النص (مثل لوحة المحل مع الأرقام والعنوان)."
      >
        <ImageUploader
          label="صورة الهيدر"
          hint="يُفضّل عرض 1400px وارتفاع 300px تقريباً — PNG / JPG / WebP"
          value={form.header_image}
          onChange={(v) => updateField('header_image', v)}
          onError={(m) => showToast(m, 'error')}
          options={{ maxW: 1400, maxH: 500, mime: 'image/jpeg', quality: 0.88, background: '#ffffff' }}
          previewClass="h-44 w-full"
          emptyText="لا توجد صورة هيدر"
        />
        <p className="rounded-lg bg-page-subtle px-3 py-2 text-page-label leading-relaxed text-page-muted">
          تُصغَّر الصورة وتُضغط تلقائياً قبل الحفظ. إذا فعّلت «إظهار صورة الهيدر» من تاب
          الفواتير فستُستخدم بدل الشعار.
        </p>
      </Card>

      <Card
        icon={ImageIcon}
        title="شعار المحل"
        subtitle="يظهر في هيدر النظام وفي الفاتورة عند عدم وجود صورة هيدر."
      >
        <ImageUploader
          label="الشعار"
          hint="PNG بخلفية شفافة أفضل"
          value={form.logo_data}
          onChange={(v) => updateField('logo_data', v)}
          onError={(m) => showToast(m, 'error')}
          options={{ maxW: 400, maxH: 400, mime: 'image/png', quality: 1 }}
          previewClass="mx-auto h-44 w-44"
          emptyText="لا يوجد شعار"
        />
      </Card>
    </div>
  );

  const renderBackup = () => (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <div className="flex flex-col gap-4">
        <Card
          icon={FolderOpen}
          title="مسار الحفظ"
          subtitle="مكان حفظ ملفات النسخ الاحتياطي (.bak) على جهاز السيرفر حيث يعمل SQL Server."
        >
          <Field
            label="مسار المجلد"
            hint="يجب أن تملك خدمة SQL Server صلاحية الكتابة على هذا المجلد."
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={form.backup_path}
                onChange={(e) => updateField('backup_path', e.target.value)}
                placeholder="C:\Backups\POS"
                className={`${inputCls} flex-1 text-left font-mono`}
              />
              <button
                type="button"
                disabled={loading || saving || pickingFolder}
                onClick={handleBrowseBackupPath}
                className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-page-border bg-page-subtle px-3.5 text-xs font-bold text-page-secondary hover:bg-page-hover disabled:opacity-40"
              >
                <FolderOpen className="h-4 w-4 text-page-accent-text" />
                <span>{pickingFolder ? 'جارٍ الفتح...' : 'تصفح'}</span>
              </button>
            </div>
          </Field>
        </Card>

        <Card icon={Clock} title="الجدولة والاحتفاظ">
          <Switch
            checked={Boolean(form.backup_settings.auto_backup)}
            onChange={(v) => updateBackupField('auto_backup', v)}
            label="تفعيل النسخ الاحتياطي التلقائي"
          />
          {form.backup_settings.start_time && <Field label="وقت بدء النسخ بتوقيت خادم البيانات">
            <input className={inputCls} type="time" value={form.backup_settings.start_time}
              onChange={e => updateBackupField('start_time', e.target.value)} />
          </Field>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="التكرار (بالساعات)">
              <input
                type="number"
                min={1}
                max={720}
                disabled={!form.backup_settings.auto_backup}
                value={form.backup_settings.interval_hours}
                onChange={(e) => updateBackupField('interval_hours', Number(e.target.value))}
                className={inputCls}
              />
            </Field>
            <Field label="الاحتفاظ بآخر (عدد نسخ)">
              <input
                type="number"
                min={1}
                max={200}
                value={form.backup_settings.keep_last}
                onChange={(e) => updateBackupField('keep_last', Number(e.target.value))}
                className={inputCls}
              />
            </Field>
          </div>
          <Switch
            checked={Boolean(form.backup_settings.include_files)}
            onChange={(v) => updateBackupField('include_files', v)}
            label="تضمين الملفات والصور المرفقة"
          />
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Card
          icon={Database}
          title="نسخة احتياطية الآن"
          subtitle="ينشئ نسخة كاملة من قاعدة البيانات في المسار المحفوظ."
        >
          <div
            className={`flex items-start gap-3 rounded-xl border px-4 py-3 ${
              backupStale ? 'border-page-warning/40 bg-page-warning-soft' : 'border-page-success/40 bg-page-success-soft'
            }`}
          >
            {backupStale ? (
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-page-warning" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-page-success" />
            )}
            <div className="min-w-0 text-xs">
              <div className="font-extrabold text-page-text">
                {lastBackup.at ? 'آخر نسخة احتياطية' : 'لم تؤخذ نسخة احتياطية بعد'}
              </div>
              {lastBackup.at && (
                <div className="mt-0.5 text-page-secondary">
                  {formatDateTime(lastBackup.at)} — {relativeAr(lastBackup.at)}
                  {formatBytes(lastBackup.size) ? ` — ${formatBytes(lastBackup.size)}` : ''}
                </div>
              )}
              {lastBackup.file && (
                <div className="mt-1 truncate tabular-nums text-page-label text-page-muted" dir="ltr" title={lastBackup.file}>
                  {fileNameOf(lastBackup.file)}
                </div>
              )}
              {backupStale && lastBackup.at && (
                <div className="mt-1 font-bold text-page-warning">النسخة قديمة، يُنصح بأخذ نسخة جديدة.</div>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={backupRunning || loading || saving}
            onClick={handleBackupNow}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-page-accent text-sm font-bold text-page-on-accent transition hover:bg-page-accent-hover disabled:opacity-50"
          >
            <Database className="h-4 w-4" />
            <span>{backupRunning ? 'جارٍ إنشاء النسخة... لا تغلق الصفحة' : 'أخذ نسخة احتياطية الآن'}</span>
          </button>
          {backupPathDirty && (
            <p className="text-page-label font-bold text-page-warning">
              غيّرت المسار ولم تحفظه بعد — احفظ الإعدادات أولاً.
            </p>
          )}
        </Card>

        <Card
          icon={ShieldAlert}
          title="تنبيه عند إغلاق النظام"
          subtitle="يمنع نسيان النسخة الاحتياطية قبل الخروج."
        >
          <Switch
            checked={Boolean(form.backup_settings.remind_on_exit)}
            onChange={(v) => updateBackupField('remind_on_exit', v)}
            label="تنبيهي بأخذ نسخة احتياطية عند الضغط على زر الإغلاق (X)"
            description="تظهر نافذة تعرض مسار الحفظ وتاريخ آخر نسخة، مع خيار النسخ ثم الإغلاق."
          />
        </Card>
      </div>
    </div>
  );

  const renderAppearance = () => (
    <Card icon={Palette} title="المظهر">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-xs font-bold text-page-secondary">
          الثيم
          <select
            className={`mt-1.5 ${inputCls}`}
            value={pendingThemeKey ?? currentThemeKey}
            onChange={(e) => setPendingThemeKey(e.target.value)}
            disabled={saving}
          >
            {Object.entries(themes).map(([key, theme]) => (
              <option key={key} value={key}>{theme.name}</option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-bold text-page-secondary">
          نوع الخط
          <select
            className={`mt-1.5 ${inputCls}`}
            value={form.font_family}
            onChange={(e) => updateField('font_family', e.target.value)}
            disabled={saving}
          >
            {!Object.hasOwn(FONT_FAMILIES, form.font_family) && (
              <option value={form.font_family}>{form.font_family}</option>
            )}
            {Object.entries(FONT_FAMILIES).map(([family, label]) => (
              <option key={family} value={family}>{label}</option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-bold text-page-secondary">
          حجم الخط
          <select
            className={`mt-1.5 ${inputCls}`}
            value={form.font_size}
            onChange={(e) => updateField('font_size', e.target.value)}
            disabled={saving}
          >
            {!FONT_SIZES.includes(form.font_size) && <option>{form.font_size}</option>}
            {FONT_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <label className="block text-xs font-bold text-page-secondary">
          لون التمييز
          <input
            type="color"
            className={`mt-1.5 ${inputCls} cursor-pointer py-1`}
            value={form.theme_color}
            onChange={(e) => updateField('theme_color', e.target.value)}
            disabled={saving}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-page-border pt-4">
        <button
          type="button"
          onClick={restoreDefaultAppearance}
          disabled={saving || appearanceIsDefault}
          className="inline-flex items-center gap-2 rounded-lg border border-page-border px-3.5 py-2 text-xs font-bold text-page-secondary transition hover:border-page-accent hover:bg-page-accent-soft disabled:opacity-40"
        >
          <RotateCcw className="h-4 w-4" />
          استعادة المظهر الافتراضي
        </button>
        <span className="text-xs text-page-muted">اضغط «حفظ الإعدادات» لتطبيق القيم.</span>
      </div>
    </Card>
  );

  const panels = {
    general: renderGeneral,
    invoice: renderInvoice,
    printing: () => <PrintingSettings project={form} />,
    branding: renderBranding,
    appearance: renderAppearance,
    backup: renderBackup,
    version: () => <VersionPanel />,
  };

  /* ───────────────────────────── العرض ───────────────────────────── */

  return (
    <ThemedPage as="main" className="flex min-h-[calc(100vh-9rem)] flex-col gap-3 p-3">
      {toast && (
        <div
          role="status"
          className={`fixed left-1/2 top-4 z-50 flex w-[calc(100%-24px)] max-w-md -translate-x-1/2 items-center gap-2 rounded-xl border bg-page-panel px-3.5 py-2.5 shadow-lg ${
            toast.type === 'error' ? 'border-page-danger/40' : 'border-page-accent/40'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="h-5 w-5 shrink-0 text-page-danger" />
          ) : (
            <CheckCircle2 className="h-5 w-5 shrink-0 text-page-accent-text" />
          )}
          <span className="flex-1 text-xs font-bold">{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="إغلاق">
            <X className="h-4 w-4 text-page-muted" />
          </button>
        </div>
      )}

      <form onSubmit={handleSave} className="flex flex-1 flex-col gap-3">
        {/* الهيدر */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-page-border bg-page-panel px-5 py-3.5 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-page-accent/25 bg-page-accent-soft text-page-accent-text">
              <Settings className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-black text-page-text">إعدادات النظام</h1>
              <p className="text-xs text-page-muted">
                بيانات المشروع، الفواتير، الطابعات، المظهر والنسخ الاحتياطي
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isDirty && (
              <span className="hidden items-center gap-1.5 rounded-full border border-page-warning/40 bg-page-warning-soft px-3 py-1 text-page-label font-bold text-page-warning sm:flex">
                <span className="h-1.5 w-1.5 rounded-full bg-page-warning" />
                تعديلات غير محفوظة
              </span>
            )}
            <button
              type="button"
              disabled={loading || saving || !isDirty || activeTab === 'printing'}
              onClick={handleReset}
              className="flex h-10 items-center gap-1.5 rounded-lg border border-page-border bg-page-panel px-3.5 text-xs font-bold text-page-secondary hover:bg-page-hover disabled:opacity-40"
            >
              <RotateCcw className="h-4 w-4" />
              <span>تراجع</span>
            </button>
            <button
              type="submit"
              disabled={loading || saving || !isDirty || activeTab === 'printing'}
              title="Ctrl + S"
              className="flex h-10 items-center gap-1.5 rounded-lg bg-page-accent px-5 text-xs font-bold text-page-on-accent hover:bg-page-accent-hover disabled:opacity-40"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'جارٍ الحفظ...' : saveAppearanceOnly ? 'حفظ المظهر' : 'حفظ الإعدادات'}</span>
            </button>
          </div>
        </header>

        {loading ? (
          <div className="flex flex-1 items-center justify-center rounded-2xl border border-page-border bg-page-panel p-8 text-sm font-bold text-page-muted">
            جارٍ تحميل الإعدادات...
          </div>
        ) : (
          <div className="grid flex-1 grid-cols-1 items-start gap-3 lg:grid-cols-[250px_minmax(0,1fr)]">
            {/* قائمة التبويبات */}
            <nav
              aria-label="أقسام الإعدادات"
              className="flex gap-1.5 overflow-x-auto rounded-2xl border border-page-border bg-page-panel p-2 shadow-sm lg:sticky lg:top-2 lg:flex-col lg:overflow-visible"
            >
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-right transition ${
                      active
                        ? 'bg-page-accent text-page-on-accent shadow-md '
                        : 'text-page-secondary hover:bg-page-hover'
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        active ? 'bg-page-on-accent/15' : 'bg-page-subtle text-page-accent-text'
                      }`}
                    >
                      <Icon className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-extrabold">{tab.label}</span>
                      <span
                        className={`hidden text-page-label lg:block ${
                          active ? 'text-page-on-accent/85' : 'text-page-muted'
                        }`}
                      >
                        {tab.desc}
                      </span>
                    </span>
                    {(dirtyByTab[tab.id] || (tab.id === 'appearance' && themeChanged)) && (
                      <span
                        className="absolute left-2.5 top-2.5 h-2 w-2 rounded-full bg-page-warning"
                        title="تعديلات غير محفوظة"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* محتوى التبويب */}
            <div className="min-w-0">
              {activeTab !== 'printing' && panels[activeTab]?.()}
              {(activeTab === 'printing' || printingVisited) && (
                <div hidden={activeTab !== 'printing'}>{panels.printing()}</div>
              )}
            </div>
          </div>
        )}
      </form>
    </ThemedPage>
  );
}
