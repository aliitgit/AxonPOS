import { useState } from 'react';
import {
  Building2,
  ImagePlus,
  ShieldCheck,
  FolderOpen,
  HardDrive,
  Folder,
  CheckCircle2,
  Server,
  Database,
  Store,
  Monitor,
  Clock,
  Copy,
  Palette,
} from 'lucide-react';
import { titles } from '../../updates/databaseMessages';
import { FONT_FAMILIES } from '../constants/theme';
import { modes } from './appearance';

export function Project({
  settings,
  identity,
  setIdentity,
  editing,
  toggle,
  signIn,
  busy,
  state,
  fail,
  disconnect,
}) {
  const [access, setAccess] = useState(false);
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
  if (!settings)
    return (
      <div className="au-pair">
        <div className="au-card au-access">
          <i className="au-icon">
            <Monitor />
          </i>
          <h2>إضافة محطة عمل</h2>
          <p>
            تستخدم هذه المحطة الاسم والشعار والنسخ الاحتياطي من قاعدة المشروع بعد الدخول. اضغط «التالي»
            للإبقاء عليها كما هي.
          </p>
          <div className="au-ok">
            <ShieldCheck size={18} />
            إعدادات المشروع محفوظة
          </div>
        </div>
        <div className="au-card au-access">
          <i className="au-icon">
            <Building2 />
          </i>
          <h2>إدارة بيانات المشروع</h2>
          {access ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                e.currentTarget.reset();
                signIn(data.get('user'), data.get('pass'));
              }}
            >
              <label>
                اسم المستخدم
                <input name="user" autoComplete="off" required maxLength={50} />
              </label>
              <label>
                كلمة المرور
                <input type="password" autoComplete="off" name="pass" required />
              </label>
              <button disabled={busy} className="au-action">
                {busy ? titles[state?.status] || 'جارٍ الاتصال…' : 'عرض إعدادات المشروع'}
              </button>
            </form>
          ) : (
            <>
              <p>
                لتخصيص الهوية أو تعديل النسخ المشترك، تحقّق من الاتصال وسجّل الدخول بحساب لديه صلاحية إدارة
                الإعدادات.
              </p>
              <button className="au-action" onClick={() => setAccess(true)}>
                تسجيل دخول الإدارة
              </button>
            </>
          )}
          <small>تنتهي جلسة الإعداد قبل الدخول إلى النظام.</small>
        </div>
      </div>
    );
  const edit = (key, value) => setIdentity({ [key]: value });
  return (
    <div className="au-pair">
      <div className="au-card">
        <label className="au-toggle">
          <input type="checkbox" checked={editing} onChange={(e) => toggle(e.target.checked)} />
          تعديل هوية المشروع لجميع الأجهزة
        </label>
        <fieldset disabled={!editing}>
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
          {editing && identity.logo_data && (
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
        <button className="au-link" disabled={busy} onClick={disconnect}>
          إنهاء جلسة الإدارة وتجاهل تغييرات المشروع
        </button>
      </div>
    </div>
  );
}

export function Storage({ path, validation, browse, busy, recovery }) {
  return (
    <div className="au-card">
      <label htmlFor="dataPath">مجلد البيانات المحلية</label>
      <div className="au-line">
        <input id="dataPath" dir="ltr" value={path} readOnly title={path} />
        <button className="au-action" disabled={busy} onClick={browse}>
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

export function Backup({ settings, editing, toggle, plan, change, pick, busy, go }) {
  if (!settings)
    return (
      <div className="au-card au-access">
        <i className="au-icon">
          <ShieldCheck />
        </i>
        <h2>الاحتفاظ بسياسة النسخ الحالية</h2>
        <p>
          لن تتغير إعدادات النسخ عند إضافة هذا الجهاز. لعرض السياسة وتعديلها سجّل الدخول من خطوة هوية المشروع.
        </p>
        <button className="au-action" onClick={() => go(1)}>
          العودة إلى هوية المشروع
        </button>
      </div>
    );
  return (
    <div className="au-card">
      <label className="au-toggle">
        <input type="checkbox" checked={editing} onChange={(e) => toggle(e.target.checked)} />
        تعديل سياسة النسخ لجميع الأجهزة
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
          إذا كان الخادم بعيداً اكتب مساره مباشرة. عند تفعيل النسخ أو تغيير المسار ستُنشأ نسخة فعلية وتُفحص قبل
          الحفظ.
        </p>
      )}
    </div>
  );
}

function policy(plan, editing) {
  if (!plan.auto_backup) return 'النسخ التلقائي متوقف';
  if (!editing && !plan.scheduled) return 'السياسة السابقة محفوظة، بلا موعد تشغيل محدد';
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
          ? 'تم الاتصال بنجاح. قاعدة البيانات جاهزة.'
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
      {state?.code === 'no-admin' && (
        <p>
          من مجلد خدمة Go وبعد تحديد DB_NAME صراحةً في ملف الاتصال، شغّل{' '}
          <bdi dir="ltr">axon-backend.exe --env-file "%APPDATA%\Axon POS\backend\.env" --init-admin NAME</bdi>{' '}
          بصلاحية مالك قاعدة البيانات وأدخل كلمة المرور في الطرفية فقط.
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
  editing,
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
          [Copy, 'مسار النسخ', settings ? plan.path || 'غير محدد' : 'دون تغيير'],
          [Clock, 'جدول النسخ', settings ? policy(plan, backup) : 'دون تغيير'],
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
      {(editing || backup) && (
        <label className="au-toggle au-warning">
          <input
            type="checkbox"
            checked={options.confirm}
            onChange={(e) => change({ confirm: e.target.checked })}
          />
          أوافق على تحديث {[editing && 'هوية المشروع', backup && 'سياسة النسخ'].filter(Boolean).join(' و')}{' '}
          لجميع الأجهزة{backup ? ' وإنشاء نسخة للتحقق عند الحاجة' : ''}.
        </label>
      )}
    </div>
  );
}
