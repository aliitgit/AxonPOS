import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CloudUpload,
  Database,
  FolderOpen,
  ListChecks,
  Palette,
  Rocket,
  Store,
  UserRoundPlus,
  Warehouse,
  Zap,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { logo } from './TitleBar';

const stages = {
  storage: ['مركز ملفات النظام', FolderOpen, 'اختر مكان ملفات هذه المحطة على الجهاز.'],
  database: ['قاعدة البيانات', Database, 'تحقق من الاتصال وحالة الترحيلات وبيانات المشروع.'],
  admin: ['مدير النظام الأول', UserRoundPlus, 'هذا الحساب لإدارة المشروع. احتفظ ببيانات الدخول في مكان آمن.'],
  project: ['هوية المشروع', Store, 'أدخل بيانات المشروع التي ستظهر في النظام والمستندات.'],
  appearance: ['تخصيص المظهر', Palette, 'اختر المظهر المريح لهذه المحطة.'],
  warehouse: ['المخزن الرئيسي', Warehouse, 'حدّد المخزن الأول الذي ستُسجّل فيه المواد والمبيعات.'],
  backup: ['النسخ الاحتياطي', CloudUpload, 'تُنشأ النسخ على خادم SQL Server بتوقيت الخادم.'],
  review: ['مراجعة الإعدادات', ListChecks, 'راجع اختياراتك قبل الحفظ. يمكنك الرجوع إلى أي مرحلة سابقة.'],
  finish: ['تهيئة النظام', Rocket],
};

export function Aurora() {
  return (
    <div className="au-sky" aria-hidden="true">
      <div className="au-light" />
      <svg viewBox="0 0 1440 850" preserveAspectRatio="none">
        <defs>
          <linearGradient id="veil" x1="0" x2="0.88" y1="0" y2="1">
            <stop stopColor="#164e83" stopOpacity="0" />
            <stop offset=".32" stopColor="#3ffbed" stopOpacity=".7" />
            <stop offset=".57" stopColor="#a78bfa" stopOpacity=".58" />
            <stop offset=".9" stopColor="#22d3ee" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="edge">
            <stop stopColor="#c4b5fd" />
            <stop offset=".4" stopColor="#2af8ec" />
            <stop offset="1" stopColor="#61b8ff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M80 -140 C390 290 1030 50 910 440 S360 560 100 1100 L-100 1040 C340 310 1140 750 690 300 Q490 130 80 -140"
          fill="url(#veil)"
        />
        <path
          d="M-135 40 C290 120 90 470 735 570 S1090 810 1620 480 Q1220 950 720 650 C390 530 40 515 -135 40"
          fill="url(#veil)"
        />
        <path
          d="M-100 690 C190 335 530 885 1040 630 S1390 380 1580 450 C1380 690 1130 780 690 765 S160 400 -100 690"
          fill="url(#edge)"
          opacity=".36"
        />
      </svg>
      <svg className="au-ribbon" viewBox="0 0 1440 850" preserveAspectRatio="none" fill="none">
        <path
          d="M162 -96 C487 340 900 99 821 462 C753 673 321 510 34 992 Q228 652 540 594 C1248 410 373 267 162 -96"
          fill="url(#veil)"
        />
        <path d="M-90 627 C140 296 631 1032 1070 606" stroke="url(#edge)" strokeWidth="2" />
        <path d="M-120 585 C199 363 510 928 1100 644" stroke="url(#edge)" opacity=".58" />
      </svg>
    </div>
  );
}

export function Welcome({ version, start, resume }) {
  return (
    <section className="au-welcome au-enter">
      <div className="au-intro">
        <img className="au-mark" src={logo} alt="" />
        <h1>
          مرحباً بك في إعداد
          <br />
          <bdi>Axon POS</bdi>
        </h1>
        <p>نظامك لإدارة المبيعات والمخزون. نجهّز معاً مساحة العمل ونربط هذا الجهاز ببيانات مشروعك.</p>
        <ul>
          {[
            [Zap, 'إعداد سريع وموجّه'],
            [ShieldCheck, 'حماية بيانات المشروع'],
            [SlidersHorizontal, 'مظهر يناسبك'],
          ].map(([Icon, text]) => (
            <li key={text}>
              <Icon size={18} />
              {text}
            </li>
          ))}
        </ul>
        <button className="au-primary" onClick={start}>
          {resume ? 'استئناف الإعداد' : 'بدء الإعداد'}
          <ArrowLeft size={21} />
        </button>
        <small>
          الإصدار <bdi>{version}</bdi>
        </small>
      </div>
      <div className="au-art">
        <img
          src={import.meta.env.BASE_URL + 'img/aurora-pos.png'}
          alt="جهاز نقاط البيع مع طابعة وقارئ باركود"
        />
      </div>
    </section>
  );
}

export function Layout({ route, page, go, next, busy, disabled, error, children }) {
  const steps = route.map((id) => stages[id]);
  const step = route.indexOf(page) + 1;
  const [name, Icon, hint] = steps[step - 1];
  return (
    <div className="au-layout">
      <aside>
        <h2>مراحل الإعداد</h2>
        <p>
          الخطوة {step} من {steps.length}
        </p>
        <nav>
          {steps.map(([title], i) => (
            <button
              key={title}
              disabled={busy || i + 1 >= step}
              aria-current={step === i + 1 ? 'step' : undefined}
              onClick={() => go(route[i])}
              className={i + 1 < step ? 'done' : ''}
            >
              <i>{i + 1 < step ? <Check size={16} /> : i + 1}</i>
              <span>{title}</span>
            </button>
          ))}
        </nav>
      </aside>
      <div className="au-body">
        <section className="au-panel au-enter" key={step}>
          <div className="au-head">
            <i>
              <Icon size={27} />
            </i>
            <div>
              <h1>{name}</h1>
              <p>{hint}</p>
            </div>
          </div>
          <div className="au-content">{children}</div>
        </section>
        {error && (
          <div className="au-error" role="alert">
            {error}
          </div>
        )}
        <footer>
          <button className="au-back" disabled={busy} onClick={() => go(route[step - 2] || 'welcome')}>
            <ArrowRight size={17} />
            السابق
          </button>
          <div className="au-dots" aria-hidden="true">
            {steps.map(([n], i) => (
              <i key={n} className={step === i + 1 ? 'active' : ''} />
            ))}
          </div>
          <button className="au-primary" disabled={disabled || busy} onClick={next}>
            {busy ? 'جارٍ التحقق…' : page === 'review' ? 'تهيئة النظام' : 'التالي'}
            {page === 'review' ? <Rocket size={19} /> : <ArrowLeft size={18} />}
          </button>
        </footer>
      </div>
    </div>
  );
}

export function Finalizing({ tasks, done, error, retry, back, enter, note }) {
  const ready = done === tasks.length;
  const percent = Math.round((done / tasks.length) * 100);
  return (
    <section className="au-final au-enter">
      <div className={'au-orbit' + (ready ? ' success' : '')}>
        <img src={logo} alt="" />
      </div>
      <h1>{ready ? 'أصبح Axon POS جاهزاً للعمل' : 'تهيئة Axon POS'}</h1>
      <p aria-live="polite">
        {ready
          ? note || 'اكتمل إعداد محطة العمل بنجاح.'
          : error
            ? 'توقفت التهيئة حتى تعالج المشكلة.'
            : tasks[done]}
      </p>
      <div className="au-meter">
        <bdi>{percent}%</bdi>
        <progress value={done} max={tasks.length} />
      </div>
      {!ready && (
        <div className="au-tasks">
          {tasks.map((task, i) => (
            <div key={task} className={i > done ? 'later' : ''}>
              {i < done ? (
                <CheckCircle2 color="#53f9d5" size={18} />
              ) : (
                <i className={i === done && !error ? 'au-spin' : ''} />
              )}
              {task}
            </div>
          ))}
        </div>
      )}
      {error && (
        <>
          <div className="au-error" role="alert">
            {error}
          </div>
          <div className="au-line">
            <button className="au-back" onClick={back}>
              مراجعة الإعدادات
            </button>
            <button className="au-primary" onClick={retry}>
              إعادة المحاولة
            </button>
          </div>
        </>
      )}
      {ready && (
        <button className="au-primary" onClick={enter}>
          الدخول إلى النظام
          <ArrowLeft size={18} />
        </button>
      )}
    </section>
  );
}
