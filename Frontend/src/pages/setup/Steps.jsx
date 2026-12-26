import {
  UserRoundPlus,
  Warehouse,
  ImagePlus,
  FolderOpen,
  HardDrive,
  Folder,
  CheckCircle2,
  Server,
  Database,
  Store,
  Clock,
  Copy,
  Palette,
} from 'lucide-react';
import { titles } from '../../updates/databaseMessages';
import { FONT_FAMILIES } from '../constants/theme';
import { modes } from './appearance';

export function Project({ identity, setIdentity, fail }) {
  async function upload(file) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1200000)
      return fail('اختر صورة PNG أو JPEG أو WebP أصغر من 1.2 ميغابايت.');
    try {
      const bitmap = await createImageBitmap(file);
      bitmap.close();
      const reader = new FileReader();
      reader.onload = () => setIdentity({ logo_data: reader.result });
      reader.readAsDataURL(file);
    } catch {
      fail('تعذّر قراءة صورة الشعار.');
    }
  }
  const edit = (key, value) => setIdentity({ [key]: value });
  return (
    <div className="au-pair">
      <div className="au-card">
        <fieldset>
          <label>
            اسم المشروع
            <input
              value={identity.project_name}
              maxLength={100}
              onChange={(e) => edit('project_name', e.target.value)}
            />
          </label>
          <label>
            رقم الهاتف <small>اختياري</small>
            <input
              type="tel"
              value={identity.phone_primary}
              maxLength={30}
              onChange={(e) => edit('phone_primary', e.target.value)}
            />
          </label>
          <label>
            العنوان <small>اختياري</small>
            <input
              value={identity.location_address}
              maxLength={200}
              onChange={(e) => edit('location_address', e.target.value)}
            />
          </label>
          <label className="au-file">
            <ImagePlus size={18} />
            اختيار شعار
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => upload(e.target.files[0])}
            />
          </label>
          {identity.logo_data && (
            <button className="au-link" onClick={() => edit('logo_data', '')}>
              إزالة الشعار
            </button>
          )}
        </fieldset>
      </div>
      <div className="au-card au-brand">
        {identity.logo_data ? <img alt="الشعار" src={identity.logo_data} /> : <Store size={48} />}
        <h2>{identity.project_name || 'اسم المشروع'}</h2>
        <p>{identity.phone_primary}</p>
        <p>{identity.location_address}</p>
      </div>
    </div>
  );
}

export function Storage({ path, validation, browse, busy, recovery, locked }) {
  return (
    <div className="au-card">
      <label htmlFor="dataPath">مجلد البيانات المحلية</label>
      <div className="au-line">
        <input id="dataPath" dir="ltr" value={path} readOnly title={path} />
        <button className="au-action" disabled={busy || locked} onClick={browse}>
          <FolderOpen size={18} />
          استعراض
        </button>
      </div>
      {validation && (
        <p className="au-ok">
          <CheckCircle2 size={18} />
          المسار صالح للكتابة
          {validation.free != null && <span> · متاح {(validation.free / 1073741824).toFixed(1)} GB</span>}
        </p>
      )}
      {validation?.printers === 'existing' && <p>سيُستخدم ملف إعدادات الطباعة الموجود دون استبداله.</p>}
      {validation?.printers === 'legacy' && <p>سننسخ إعدادات الطباعة السابقة مع الاحتفاظ بالأصل.</p>}
      {recovery && validation?.printers === 'empty' && (
        <p>لا توجد إعدادات طباعة هنا. تحقق من المجلد قبل اعتماده.</p>
      )}
      <div className="au-folders">
        {[
          ['config', 'الإعدادات'],
          ['logs', 'السجلات'],
          ['templates', 'القوالب'],
          ['exports', 'التصدير'],
          ['temp', 'ملفات مؤقتة'],
        ].map(([dir, label]) => (
          <div key={dir}>
            <Folder size={27} />
            <b>{dir}</b>
            {label}
          </div>
        ))}
      </div>
      <p>هذا المسار خاص بالتطبيق على هذا الجهاز. ملفات SQL Server تبقى على خادم البيانات.</p>
    </div>
  );
}

export function Backup({ editing, toggle, plan, change, pick, busy }) {
  return (
    <div className="au-card">
      <label className="au-toggle">
        <input type="checkbox" checked={editing} onChange={(e) => toggle(e.target.checked)} />
        تحديد مجلد النسخ وجدولته الآن
      </label>
      <fieldset disabled={!editing || busy}>
        <label>مجلد النسخ على خادم البيانات</label>
        <div className="au-line">
          <input
            dir="ltr"
            aria-label="مسار النسخ"
            value={plan.path}
            onChange={(e) => change({ path: e.target.value })}
          />
          <button className="au-action" onClick={pick}>
            <FolderOpen size={18} />
            تصفّح محلي
          </button>
        </div>
        <label className="au-toggle">
          <input
            type="checkbox"
            checked={plan.auto_backup}
            onChange={(e) => change({ auto_backup: e.target.checked })}
          />
          النسخ التلقائي
        </label>
        <div className="au-trio">
          <label>
            وقت البدء
            <input
              disabled={!plan.auto_backup}
              type="time"
              value={plan.start_time}
              onChange={(e) => change({ start_time: e.target.value })}
            />
          </label>
          <label>
            كل كم ساعة؟
            <input
              disabled={!plan.auto_backup}
              type="number"
              min="1"
              max="720"
              value={plan.interval_hours}
              onChange={(e) => change({ interval_hours: e.target.value })}
            />
          </label>
          <label>
            نسخ للاحتفاظ
            <input
              type="number"
              min="1"
              max="200"
              value={plan.keep_last}
              onChange={(e) => change({ keep_last: e.target.value })}
            />
          </label>
        </div>
      </fieldset>
      <p>
        {policy(plan, editing)}. يلزم بقاء خدمة التطبيق قيد التشغيل على جهاز واحد على الأقل. الاحتفاظ التلقائي
        بعدد محدد من النسخ يتطلب تشغيل الخدمة على خادم البيانات.
      </p>
      {editing && (
        <p>
          إذا كان الخادم بعيداً اكتب مساره مباشرة. سنفحص المسار بنسخة تحقق قبل الحفظ. تبدأ نسخ المشروع بالموعد
          المحدد.
        </p>
      )}
    </div>
  );
}

function policy(plan, editing) {
  if (!plan.auto_backup) return 'النسخ التلقائي متوقف';
  if (!editing && !plan.scheduled) return 'النسخ التلقائي غير مُفعّل. يمكنك إعداده لاحقاً من الإعدادات';
  return (
    'بدءاً من ' +
    plan.start_time +
    ' كل ' +
    plan.interval_hours +
    ' ساعة، والاحتفاظ بآخر ' +
    plan.keep_last +
    ' نسخ'
  );
}

export function DatabaseStep({ state, test, busy }) {
  const info = state?.database;
  const ready = state?.status === 'ready';
  return (
    <div className="au-card">
      <div className={ready ? 'au-ok' : 'au-state'}>
        <Server size={22} />
        {ready
          ? 'تم الاتصال بنجاح واكتملت الترحيلات.'
          : titles[state?.status] || 'اختبر الاتصال بخادم SQL Server'}
      </div>
      <Summary
        rows={[
          [
            Server,
            'خدمة SQL Server',
            state?.connected ? 'متاحة' : state?.status === 'failed' ? 'تعذّر الاتصال' : 'بانتظار الفحص',
          ],
          [Database, 'قاعدة البيانات', info?.database || 'حسب إعدادات الخدمة'],
          [
            CheckCircle2,
            'ترحيلات قاعدة البيانات',
            ready
              ? 'مكتملة · إصدار المخطط ' + state.done
              : state?.total
                ? state.done + ' / ' + state.total
                : 'بانتظار التحقق',
          ],
        ]}
      />
      <details>
        <summary>إعدادات الاتصال المتقدمة</summary>
        <p>
          الخادم والنسخة <bdi>{info?.server || 'حسب إعدادات الخدمة'}</bdi> · المنفذ {info?.port || 'تلقائي'} ·
          المصادقة <bdi>{info?.auth || 'حسب إعدادات الخدمة'}</bdi>
        </p>
        <p>
          يقرأ التطبيق إعدادات SQL Server من بيئة الخدمة أو ملف الاتصال المحفوظ على الجهاز. لتغيير الاتصال،
          راجع المسؤول ثم أعد الفحص.
        </p>
        <p>استخدم قاعدة Axon معتمدة. لا ينشئ المعالج قاعدة فارغة ولا يغيّر تخويل الترحيلات.</p>
      </details>
      {state?.setup && (
        <p className={state.setup.problem ? 'au-error' : 'au-ok'}>
          {state.setup.problem ||
            (state.setup.ready
              ? 'مشروع مهيّأ. سنحافظ على بيانات المشروع وإعداداته.'
              : state.setup.needsAdmin
                ? 'لا يوجد مدير سابق. ستنشئ حساب المدير الأول في الخطوة التالية.'
                : 'سنكمل البيانات الأساسية الناقصة فقط.')}
        </p>
      )}
      <button className="au-action" onClick={test} disabled={busy}>
        {busy ? 'جارٍ الفحص…' : 'اختبار الاتصال'}
      </button>
    </div>
  );
}

function Summary({ rows }) {
  return (
    <div className="au-summary">
      {rows.map(([Icon, label, value]) => (
        <div key={label}>
          <Icon size={17} />
          <span>{label}</span>
          <bdi>{value}</bdi>
        </div>
      ))}
    </div>
  );
}
export function Review({
  config,
  settings,
  identity,
  plan,
  admin,
  warehouse,
  backup,
  style,
  path,
  state,
  options,
  change,
}) {
  return (
    <div className="au-card">
      <Summary
        rows={[
          ...(admin ? [[UserRoundPlus, 'مدير النظام', admin.fullName + ' · ' + admin.username]] : []),
          ...(warehouse ? [[Warehouse, 'المخزن الرئيسي', warehouse]] : []),
          ...(state?.setup?.needsCash ? [[Store, 'الزبون النقدي', 'بدون حساب دين']] : []),
          [Store, 'المشروع', settings ? identity.project_name : 'حسب المشروع عند الدخول'],
          [
            Palette,
            'المظهر والخط',
            <span key="look">
              <i style={{ background: style.theme_color }} />
              {modes[style.mode]} · {FONT_FAMILIES[style.font_family]} · {style.font_size}
            </span>,
          ],
          [HardDrive, 'مركز الملفات', path],
          [Copy, 'مسار النسخ', settings ? (backup ? plan.path : 'غير محدد') : 'دون تغيير'],
          [Clock, 'جدول النسخ', settings ? (backup ? policy(plan, true) : 'غير مفعّل') : 'دون تغيير'],
          [
            Database,
            'SQL Server',
            state?.status === 'ready' ? 'متصل · إصدار المخطط ' + state.done : 'أعد الفحص',
          ],
        ]}
      />
      {config.shortcut === 'available' ? (
        <label className="au-toggle">
          <input
            type="checkbox"
            checked={options.shortcut}
            onChange={(e) => change({ shortcut: e.target.checked })}
          />
          إنشاء اختصار على سطح المكتب
        </label>
      ) : (
        <p>
          {config.shortcut === 'exists'
            ? 'اختصار سطح المكتب موجود.'
            : config.shortcut === 'occupied'
              ? 'يوجد اختصار آخر بنفس الاسم، سيبقى دون تغيير.'
              : 'إنشاء الاختصار متاح في النسخة المثبّتة على Windows.'}
        </p>
      )}
      {config.cleanup ? (
        <label className="au-toggle">
          <input
            type="checkbox"
            checked={options.cleanup}
            onChange={(e) => change({ cleanup: e.target.checked })}
          />
          نقل ملف التنصيب الأصلي إلى سلة المحذوفات بعد النجاح
        </label>
      ) : (
        <small>لم يُحدّد ملف التنصيب الأصلي بشكل موثوق، سيبقى دون تغيير.</small>
      )}
      {backup && (
        <label className="au-toggle au-warning">
          <input
            type="checkbox"
            checked={options.confirm}
            onChange={(e) => change({ confirm: e.target.checked })}
          />
          أوافق على اعتماد سياسة النسخ للمشروع وإنشاء نسخة تحقق قبل الحفظ.
        </label>
      )}
    </div>
  );
}

export function AdminStep({ value, change }) {
  return (
    <div className="au-card">
      <div className="au-pair">
        {[
          ['fullName', 'الاسم الكامل'],
          ['username', 'اسم المستخدم'],
          ['password', 'كلمة المرور'],
          ['confirm', 'تأكيد كلمة المرور'],
        ].map(([field, label], i) => (
          <label key={field}>
            {label}
            <input
              name={field}
              dir={i === 0 ? 'auto' : 'ltr'}
              value={value[field]}
              maxLength={i === 0 ? 100 : i === 1 ? 50 : 72}
              type={i > 1 ? 'password' : 'text'}
              autoComplete={i > 1 ? 'new-password' : 'off'}
              onChange={(e) => change({ ...value, [field]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <p>استخدم كلمة مرور من 12 حرفاً على الأقل وبحد أقصى 72 بايت. لن تُحفظ كلمة المرور في مسودة الإعداد.</p>
    </div>
  );
}

export function WarehouseStep({ value, change }) {
  return (
    <div className="au-card au-access">
      <i className="au-icon">
        <Warehouse />
      </i>
      <label>
        اسم المخزن الرئيسي
        <input name="warehouse" value={value} maxLength={150} onChange={(e) => change(e.target.value)} />
      </label>
      <p>سيُنشأ المخزن فارغاً. يمكنك إضافة المواد والأرصدة الفعلية بعد تسجيل الدخول.</p>
    </div>
  );
}
