import { useEffect, useRef, useState } from 'react';
import { setupService as setup } from '../../services/setupService';
import { apiRequest } from '../../api/client';
import { useTheme } from '../constants/ThemeContext';
import { DEFAULT_APPEARANCE, FONT_FAMILIES } from '../constants/theme';
import { normalizeAppearance } from '../../utils/applySystemAppearance';
import { reasons } from '../../updates/databaseMessages';
import { TitleBar } from './TitleBar';
import { Aurora, Welcome, Layout, Finalizing } from './SetupLayout';
import { modes } from './appearance';
import { AppearanceStep } from './AppearanceStep';
import { Project, Storage, Backup, DatabaseStep, Review } from './Steps';
import './setup.css';

const draftKey = 'axon:setup-local-draft';
const defaults = { ...DEFAULT_APPEARANCE, mode: 'system', theme_color: '#2563eb' };
function draft() {
  try {
    const stored = JSON.parse(localStorage.getItem(draftKey));
    if (Object.hasOwn(modes, stored?.mode) && Object.hasOwn(FONT_FAMILIES, stored?.font_family))
      return { ...normalizeAppearance(stored), mode: stored.mode };
  } catch {
    /* No local choices to restore. */
  }
}
const identityOf = (s) => ({
  project_name: s.project_name,
  phone_primary: s.phone_primary,
  location_address: s.location_address,
  logo_data: s.logo_data,
});
function planOf(s) {
  const b = s.backup_settings || {};
  return {
    path: s.backup_path || '',
    auto_backup: Boolean(b.auto_backup),
    start_time: b.start_time || '02:00',
    scheduled: Boolean(b.start_time),
    interval_hours: b.interval_hours || 24,
    keep_last: b.keep_last || 10,
  };
}
const inRange = (v, n) => Number.isInteger(+v) && +v >= 1 && +v <= n;
const authorized = (token, path, method = 'GET', body) =>
  apiRequest(path, { method, body, headers: { Authorization: 'Bearer ' + token } });
const revoke = (token) => token && authorized(token, '/api/logout', 'POST').catch(() => {});

export default function SetupPage({ onReady }) {
  const { toggleTheme, updateAppearance } = useTheme();
  const [config, setConfig] = useState(null);
  const [attempt, reload] = useState(0);
  const [step, setStep] = useState(0);
  const [path, setPath] = useState('');
  const [validation, setValidation] = useState(null);
  const [style, setStyle] = useState(() => draft() || defaults);
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(null);
  const [settings, setSettings] = useState(null);
  const [identity, setIdentity] = useState({});
  const [plan, setPlan] = useState({});
  const [editing, toggleIdentity] = useState(false);
  const [backup, toggleBackup] = useState(false);
  const [options, setOptions] = useState({ confirm: false, shortcut: true, cleanup: false });
  const [done, setDone] = useState(0);
  const [progressLabels, setProgressLabels] = useState([]);
  const [note, setNote] = useState('');
  const session = useRef(null);
  const saved = useRef(null);
  const recovery = config?.state === 'corrupt' || config?.state === 'recovery';
  const shared = editing || backup;

  useEffect(() => {
    let active = true;
    setup
      .getStatus()
      .then((result) => {
        if (!active) return;
        if (result.state === 'ready') return onReady();
        setPath(result.path);
        setConfig(result);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [attempt, onReady]);
  useEffect(() => {
    if (step > 0 && step < 7) {
      try {
        localStorage.setItem(draftKey, JSON.stringify(style));
      } catch {
        /* Optional resume. */
      }
    }
  }, [step, style]);
  useEffect(
    () => () => {
      void revoke(session.current);
    },
    [],
  );

  async function run(action) {
    if (busy) return;
    setBusy(true);
    fail('');
    try {
      await action();
    } catch (e) {
      fail(e.message || 'تعذّر إكمال العملية. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  }
  async function validate(value) {
    setValidation(null);
    setValidation(await setup.validatePath(value));
  }
  function browse() {
    return run(async () => {
      const value = await setup.selectFolder();
      if (value) {
        setPath(value);
        await validate(value);
      }
    });
  }
  async function check() {
    let result = await setup.checkDatabase(true);
    setState(result);
    while (!['ready', 'failed', 'incompatible'].includes(result.status)) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      result = await setup.checkDatabase(false);
      setState(result);
    }
    if (result.status !== 'ready' || !result.connected || !(result.done > 0))
      throw new Error(reasons[result.code] || 'لم يكتمل فحص قاعدة البيانات.');
    return result;
  }
  function signIn(username, password) {
    return run(async () => {
      await check();
      const { token } = await apiRequest('/api/login', { method: 'POST', body: { username, password } });
      if (!token) throw new Error('لم ينجح تسجيل الدخول.');
      try {
        const { settings: s, setup_revision } = await authorized(token, '/api/settings');
        if (!s?.backup_settings) throw new Error('يتطلب تعديل المشروع صلاحية إدارة الإعدادات.');
        session.current = token;
        setSettings({ ...s, setup_revision });
        setIdentity(identityOf(s));
        setPlan(planOf(s));
      } catch (e) {
        void revoke(token);
        throw e;
      }
    });
  }
  function disconnect() {
    void revoke(session.current);
    session.current = null;
    setSettings(null);
    toggleBackup(false);
    toggleIdentity(false);
    setIdentity({});
    setPlan({});
    fail('');
  }
  function go(n) {
    setOptions((o) => ({ ...o, confirm: false }));
    setStep(n);
    fail('');
    if (n === 3) run(() => validate(path));
  }
  const patch = {
    revision: settings?.setup_revision,
    confirm: options.confirm,
    identity: editing ? identity : undefined,
    backup: backup
      ? {
          auto_backup: plan.auto_backup,
          start_time: plan.start_time,
          interval_hours: +plan.interval_hours,
          keep_last: +plan.keep_last,
        }
      : undefined,
    path: backup ? plan.path.trim() : undefined,
  };
  const tasks = [
    ['التحقق من مجلد البيانات', () => validate(path)],
    ['فحص اتصال SQL Server وتوافق الترحيلات', check],
    ...(shared
      ? [
          [
            backup ? 'التحقق من النسخ وحفظ إعدادات المشروع' : 'حفظ هوية المشروع',
            async () => {
              const key = JSON.stringify(patch);
              if (saved.current === key) return;
              const result = await authorized(session.current, '/api/settings/setup', 'PUT', patch);
              if (!result.success) throw new Error('لم يتم حفظ بيانات المشروع.');
              saved.current = key;
            },
          ],
        ]
      : []),
    [
      'تطبيق المظهر والخط',
      () => {
        toggleTheme(style.mode);
        updateAppearance(style, 'setup');
      },
    ],
    ...(config?.shortcut === 'available' && options.shortcut
      ? [
          [
            'إنشاء اختصار سطح المكتب',
            async () => {
              if ((await setup.createShortcut()) !== 'exists')
                throw new Error('تعذّر إنشاء الاختصار. راجع إعدادات سطح المكتب.');
            },
          ],
        ]
      : []),
    [
      'تجهيز المجلدات وحفظ إعدادات المحطة',
      async () => {
        const result = await setup.initialize(path, options.cleanup);
        if (result.state !== 'ready') throw new Error('تعذّر اعتماد إعدادات الجهاز.');
        if (options.cleanup && !result.cleaned) setNote('احتُفظ بملف التنصيب الأصلي.');
        void revoke(session.current);
        session.current = null;
        try {
          localStorage.removeItem(draftKey);
        } catch {
          /* Already committed. */
        }
      },
    ],
  ];
  function finalize() {
    return run(async () => {
      setProgressLabels(tasks.map(([label]) => label));
      setDone(0);
      setStep(7);
      for (const [i, [, task]] of tasks.entries()) {
        await task();
        setDone(i + 1);
      }
    });
  }
  function next() {
    if (step === 6) return finalize();
    if (step === 1 && editing && !identity.project_name.trim()) return fail('اكتب اسم المشروع.');
    if (
      step === 4 &&
      backup &&
      (!plan.path.trim() ||
        !plan.start_time ||
        !inRange(plan.interval_hours, 720) ||
        !inRange(plan.keep_last, 200))
    )
      return fail('حدد المسار والوقت والتكرار بين 1 و720 ساعة وعدد النسخ بين 1 و200.');
    if (step === 5 && state?.status !== 'ready')
      return run(async () => {
        await check();
        go(6);
      });
    go(step + 1);
  }
  const storage = <Storage {...{ path, validation, browse, busy, recovery }} />;
  let content;
  if (!config)
    content = (
      <div className="au-wait">
        {error || 'جارٍ فحص إعدادات الجهاز…'}
        {error && (
          <button
            className="au-primary"
            onClick={() => {
              fail('');
              reload((x) => x + 1);
            }}
          >
            إعادة الفحص
          </button>
        )}
      </div>
    );
  else if (recovery)
    content = (
      <section className="au-panel au-recovery">
        <h1>استعادة مسار البيانات</h1>
        <p>
          {config.state === 'corrupt'
            ? 'ملف التهيئة تالف. اختر مجلد البيانات السابق. سنحتفظ بنسخة من الملف التالف عند التأكيد.'
            : 'المسار المحفوظ غير متاح. أعد توصيل القرص أو اختر موقع البيانات الجديد.'}
        </p>
        {storage}
        {error && <div className="au-error">{error}</div>}
        <div className="au-line">
          <button
            className="au-action"
            disabled={busy}
            onClick={() => {
              setConfig(null);
              fail('');
              reload((x) => x + 1);
            }}
          >
            إعادة الفحص
          </button>
          <button
            className="au-primary"
            disabled={!validation || busy}
            onClick={() =>
              run(async () => {
                await setup.recoverPath(path);
                onReady();
              })
            }
          >
            تأكيد استعادة المسار
          </button>
        </div>
      </section>
    );
  else if (step === 0) content = <Welcome version={config.version} resume={!!draft()} start={() => go(1)} />;
  else if (step === 7)
    content = (
      <Finalizing
        tasks={progressLabels}
        {...{ done, error, note }}
        retry={finalize}
        back={() => go(6)}
        enter={onReady}
      />
    );
  else
    content = (
      <Layout
        {...{ step, go, next, busy, error }}
        disabled={(step === 3 && !validation) || (step === 6 && shared && !options.confirm)}
      >
        {step === 1 && (
          <Project
            {...{ settings, identity, editing, signIn, busy, state, fail, disconnect }}
            toggle={(v) => {
              toggleIdentity(v);
              if (!v) setIdentity(identityOf(settings));
            }}
            setIdentity={(v) => setIdentity((prev) => ({ ...prev, ...v }))}
          />
        )}
        {step === 2 && (
          <AppearanceStep
            style={style}
            name={identity.project_name}
            change={(v) => setStyle((prev) => ({ ...prev, ...v }))}
          />
        )}
        {step === 3 && storage}
        {step === 4 && (
          <Backup
            {...{ settings, plan, busy, go }}
            editing={backup}
            toggle={(v) => {
              toggleBackup(v);
              if (!v) setPlan(planOf(settings));
            }}
            change={(v) => setPlan((prev) => ({ ...prev, ...v }))}
            pick={() =>
              run(async () => {
                const result = await authorized(session.current, '/api/settings/pick-folder');
                if (result.path) setPlan((prev) => ({ ...prev, path: result.path }));
              })
            }
          />
        )}
        {step === 5 && <DatabaseStep state={state} test={() => run(check)} busy={busy} />}
        {step === 6 && (
          <Review
            {...{ config, settings, identity, plan, editing, backup, style, path, state, options }}
            change={(v) => setOptions((prev) => ({ ...prev, ...v }))}
          />
        )}
      </Layout>
    );
  return (
    <main dir="rtl" className={'aurora ' + (step > 0 && step < 7 ? 'au-glass' : '')}>
      <Aurora />
      <TitleBar />
      {content}
    </main>
  );
}
