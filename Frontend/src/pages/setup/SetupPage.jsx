import { useEffect, useState } from 'react';
import { setupService as setup } from '../../services/setupService';

import { useTheme } from '../constants/ThemeContext';
import { DEFAULT_APPEARANCE, FONT_FAMILIES } from '../constants/theme';
import { normalizeAppearance } from '../../utils/applySystemAppearance';
import { reasons } from '../../updates/databaseMessages';
import { TitleBar } from './TitleBar';
import { Aurora, Welcome, Layout, Finalizing } from './SetupLayout';
import { modes } from './appearance';
import { AppearanceStep } from './AppearanceStep';
import { AdminStep, WarehouseStep, Project, Storage, Backup, DatabaseStep, Review } from './Steps';
import './setup.css';

const draftKey = 'axon:setup-local-draft';
const defaults = { ...DEFAULT_APPEARANCE, mode: 'system', theme_color: '#2563eb' };
function draft() {
  try {
    const stored = JSON.parse(localStorage.getItem(draftKey));
    if (Object.hasOwn(modes, stored?.mode) && Object.hasOwn(FONT_FAMILIES, stored?.font_family))
      return { ...normalizeAppearance(stored), mode: stored.mode, chosen: stored.chosen === true };
  } catch {
    /* No local choices to restore. */
  }
}

const emptyAdmin = { fullName: '', username: '', password: '', confirm: '' };
const inRange = (v, n) => Number.isInteger(+v) && +v >= 1 && +v <= n;
function stepsFor(p) {
  return [
    'storage',
    'database',
    ...(p?.needsAdmin ? ['admin'] : []),
    ...(p?.needsProject ? ['project'] : []),
    'appearance',
    ...(p?.needsWarehouse ? ['warehouse'] : []),
    ...(p?.needsProject ? ['backup'] : []),
    'review',
    'finish',
  ];
}
export default function SetupPage({ onReady, resume }) {
  const { toggleTheme, updateAppearance } = useTheme();
  const [config, setConfig] = useState(resume);
  const [page, setPage] = useState('welcome');
  const [path, setPath] = useState(resume?.path || '');
  const [validation, setValidation] = useState(null);
  const [style, setStyle] = useState(() => draft() || defaults);
  const [chosen, choose] = useState(() => draft()?.chosen === true);
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(null);
  const [identity, setIdentity] = useState({
    project_name: '',
    phone_primary: '',
    location_address: '',
    logo_data: '',
  });
  const [warehouse, setWarehouse] = useState('المخزن الرئيسي');
  const [admin, setAdmin] = useState(emptyAdmin);
  const [plan, setPlan] = useState({
    auto_backup: true,
    start_time: '02:00',
    keep_last: 10,
    interval_hours: 24,
    path: '',
  });
  const [backup, toggleBackup] = useState(false);
  const [options, setOptions] = useState({ confirm: false, shortcut: true, cleanup: false });
  const [done, setDone] = useState(0);
  const [labels, setLabels] = useState([]);
  const [note, setNote] = useState('');
  const recovery = ['corrupt', 'recovery'].includes(config?.state);
  const project = state?.setup;
  const route = stepsFor(project);

  useEffect(() => {
    if (resume) return;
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
  }, [resume, onReady]);
  useEffect(() => {
    if (page !== 'welcome' && page !== 'finish') {
      try {
        localStorage.setItem(draftKey, JSON.stringify({ ...style, chosen }));
      } catch {
        /* Resume is optional. */
      }
    }
  }, [page, style, chosen]);

  async function run(action) {
    if (busy) return;
    setBusy(true);
    fail('');
    try {
      await action();
    } catch (e) {
      fail(e.message || 'تعذّر إكمال العملية. أعد المحاولة.');
    } finally {
      setBusy(false);
    }
  }
  async function validate(value) {
    setValidation(null);
    if (value) setValidation(await setup.validatePath(value));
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
  function go(n) {
    setOptions((o) => ({ ...o, confirm: false }));
    setPage(n);
    fail('');
    if (n === 'storage') run(() => validate(path));
  }
  async function check() {
    let result = await setup.checkDatabase(true);
    setState(result);
    while (!['ready', 'failed', 'incompatible'].includes(result.status)) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      result = await setup.checkDatabase(false);
      setState(result);
    }
    if (result.status !== 'ready' || !result.connected || !result.done || !result.setup)
      throw new Error(reasons[result.code] || 'تعذّر فحص جاهزية المشروع.');
    if (!result.setup.needsAdmin) setAdmin(emptyAdmin);
    return result.setup;
  }
  function finalize() {
    return run(async () => {
      const tasks = [
        ['التحقق من ملفات المحطة', () => validate(path)],
        [
          'فحص اتصال SQL Server والترحيلات',
          async () => {
            const current = await check();
            if (!current.ready && current.problem) throw new Error(current.problem);
            if (stepsFor(current).join() !== route.join() || current.needsCash !== project.needsCash)
              throw new Error('تغيّرت حالة المشروع. ارجع إلى المراجعة وتحقق من الخطوات المطلوبة.');
          },
        ],
        ...(!project.ready
          ? [
              [
                'إنشاء البيانات الأساسية والتحقق من الحفظ',
                async () => {
                  const result = await setup.provision({
                    admin: project.needsAdmin
                      ? { fullName: admin.fullName, username: admin.username, password: admin.password }
                      : undefined,
                    identity: project.needsProject
                      ? {
                          ...identity,
                          font_family: style.font_family,
                          font_size: style.font_size,
                          theme_color: style.theme_color,
                        }
                      : undefined,
                    warehouse: project.needsWarehouse ? warehouse : '',
                    plan:
                      project.needsProject && backup
                        ? {
                            auto_backup: plan.auto_backup,
                            start_time: plan.start_time,
                            keep_last: +plan.keep_last,
                            interval_hours: +plan.interval_hours,
                          }
                        : undefined,
                    path: project.needsProject && backup ? plan.path.trim() : '',
                  });
                  if (!result.ready) throw new Error('أعد فحص جاهزية المشروع.');
                  setAdmin(emptyAdmin);
                  setState((prev) => ({ ...prev, setup: result }));
                },
              ],
            ]
          : []),
        [
          'تطبيق مظهر المحطة',
          () => {
            if (chosen || config.state === 'first') {
              toggleTheme(style.mode);
              updateAppearance(style, 'setup');
            }
          },
        ],
        ...(config.shortcut === 'available' && options.shortcut
          ? [
              [
                'إنشاء اختصار سطح المكتب',
                async () => {
                  if ((await setup.createShortcut()) !== 'exists')
                    throw new Error('تعذر إنشاء الاختصار. تحقق من مجلد سطح المكتب.');
                },
              ],
            ]
          : []),
        [
          'التحقق النهائي واعتماد المحطة',
          async () => {
            const result = await setup.initialize(path, options.cleanup);
            if (result.state !== 'ready') throw new Error('لم يتم اعتماد المحطة بعد.');
            if (options.cleanup && !result.cleaned) setNote('احتُفظ بملف التنصيب الأصلي.');
            try {
              localStorage.removeItem(draftKey);
            } catch {
              /* Setup is already committed. */
            }
          },
        ],
      ];
      setLabels(tasks.map(([title]) => title));
      setDone(0);
      setPage('finish');
      for (const [i, [, task]] of tasks.entries()) {
        await task();
        setDone(i + 1);
      }
    });
  }
  function next() {
    if (page === 'review') return finalize();
    if (page === 'database')
      return run(async () => {
        const p = await check();
        if (!p.ready && !p.allowed) return fail('عالج المشكلة الموضحة أعلاه ثم أعد اختبار الاتصال.');
        go(stepsFor(p)[2]);
      });
    if (page === 'admin') {
      if (!admin.fullName.trim() || !admin.username.trim()) return fail('أدخل الاسم الكامل واسم المستخدم.');
      if (
        Array.from(admin.password.trim()).length < 12 ||
        new TextEncoder().encode(admin.password).length > 72
      )
        return fail('تحقق من طول كلمة المرور.');
      if (admin.password !== admin.confirm) return fail('كلمتا المرور غير متطابقتين.');
    }
    if (page === 'project' && !identity.project_name.trim()) return fail('اكتب اسم المشروع.');
    if (page === 'warehouse' && !warehouse.trim()) return fail('اكتب اسم المخزن الرئيسي.');
    if (
      page === 'backup' &&
      backup &&
      (!plan.path.trim() ||
        !plan.start_time ||
        !inRange(plan.interval_hours, 720) ||
        !inRange(plan.keep_last, 200))
    )
      return fail('حدد المسار والوقت والتكرار بين 1 و720 ساعة وعدد النسخ بين 1 و200.');
    go(route[route.indexOf(page) + 1]);
  }
  let content;
  if (!config)
    content = (
      <div className="au-wait">
        {error || 'جارٍ فحص إعدادات الجهاز…'}
        {error && (
          <button className="au-primary" onClick={() => window.location.reload()}>
            إعادة الفحص
          </button>
        )}
      </div>
    );
  else if (page === 'welcome')
    content = (
      <Welcome
        version={config.version}
        resume={!!draft() || !!resume || config.state !== 'first'}
        start={() => go('storage')}
      />
    );
  else if (page === 'finish')
    content = (
      <Finalizing
        tasks={labels}
        {...{ done, error, note }}
        retry={finalize}
        back={() => go('database')}
        enter={onReady}
      />
    );
  else
    content = (
      <Layout
        {...{ route, page, go, next, busy, error }}
        disabled={
          (page === 'storage' && !validation) ||
          (page === 'review' && project?.needsProject && backup && !options.confirm)
        }
      >
        {page === 'storage' && (
          <>
            {recovery && (
              <div className="au-warning">
                {config.state === 'corrupt'
                  ? 'ملف التهيئة تالف. اختر مجلد البيانات السابق وسنحتفظ بنسخة من الملف عند الاعتماد.'
                  : 'مسار البيانات السابق غير متاح. أعد توصيل القرص أو اختر مجلداً آخر.'}
                <button className="au-link" onClick={() => window.location.reload()}>
                  إعادة الفحص
                </button>
              </div>
            )}
            {resume && <p>مسار المحطة محفوظ. سنكمل فقط ما ينقص قاعدة المشروع.</p>}
            <Storage {...{ path, validation, browse, busy, recovery }} locked={!!resume} />
          </>
        )}
        {page === 'database' && <DatabaseStep state={state} test={() => run(check)} busy={busy} />}
        {page === 'admin' && <AdminStep value={admin} change={setAdmin} />}
        {page === 'project' && (
          <Project
            identity={identity}
            setIdentity={(v) => setIdentity((prev) => ({ ...prev, ...v }))}
            fail={fail}
          />
        )}
        {page === 'appearance' && (
          <AppearanceStep
            style={style}
            name={identity.project_name}
            change={(v) => {
              choose(true);
              setStyle((prev) => ({ ...prev, ...v }));
            }}
          />
        )}
        {page === 'warehouse' && <WarehouseStep value={warehouse} change={setWarehouse} />}
        {page === 'backup' && (
          <Backup
            {...{ plan, busy }}
            editing={backup}
            toggle={toggleBackup}
            change={(v) => setPlan((prev) => ({ ...prev, ...v }))}
            pick={() =>
              run(async () => {
                const value = await setup.backupFolder();
                if (value) setPlan((prev) => ({ ...prev, path: value }));
              })
            }
          />
        )}
        {page === 'review' && (
          <Review
            {...{ config, identity, plan, style, path, state, options }}
            settings={project.needsProject}
            admin={project.needsAdmin && admin}
            warehouse={project.needsWarehouse && warehouse}
            backup={project.needsProject && backup}
            change={(v) => setOptions((prev) => ({ ...prev, ...v }))}
          />
        )}
      </Layout>
    );
  return (
    <main dir="rtl" className={'aurora ' + (!['welcome', 'finish'].includes(page) ? 'au-glass' : '')}>
      <Aurora />
      <TitleBar />
      {content}
    </main>
  );
}
