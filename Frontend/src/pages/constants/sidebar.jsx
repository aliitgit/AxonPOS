import React, { useState, useEffect } from 'react';
import { NAV_ITEMS } from './navigation';
import { useTheme } from './ThemeContext';
import { hasPermission } from '../../utils/permissionHelper';
import { getSystemHealth } from '../../api/settings/systemSettingsApi';
import { PanelRightClose, PanelRightOpen, ChevronDown } from 'lucide-react';

const DEFAULT_NAME = 'نظام نقاط البيع';
const HEALTH_POLL_MS = 30000;
const SLOW_MS = 800;

// حالات الاتصال: checking | ok | slow | down
const STATUS_META = {
  checking: { dot: 'bg-slate-400', text: 'جارٍ الفحص...', pulse: true },
  ok: { dot: 'bg-emerald-500', text: 'قاعدة البيانات متصلة', pulse: false },
  slow: { dot: 'bg-amber-500', text: 'الاتصال بطيء', pulse: true },
  down: { dot: 'bg-rose-500', text: 'لا يوجد اتصال بالقاعدة', pulse: true },
};

export default function Sidebar({ activeTab, setActiveTab, isCollapsed, setIsCollapsed }) {
  const { theme } = useTheme();

  const [openMenus, setOpenMenus] = useState({});
  const [brand, setBrand] = useState({ name: '', logo: '' });
  const [health, setHealth] = useState({ status: 'checking', latency: null, backendVersion: '' });

  // 🪄 هذا الـ useEffect يغلق القائمة تلقائياً إذا انتقل المستخدم لتبويب خارج قسم "المواد"
  useEffect(() => {
    // إذا لم يكن الـ activeTab الحالي ينتمي إلى المواد أو أبنائها، أغلق قائمة المواد
    const isItemRelated = activeTab === 'item' || activeTab === 'item-add';
    if (!isItemRelated) {
      setOpenMenus(prev => ({ ...prev, item: false }));
    } else {
      // وإذا صار واحد من تبويبات المواد هو النشط، نفتح قائمتها تلقائياً بشكل أنيق
      setOpenMenus(prev => ({ ...prev, item: true }));
    }
  }, [activeTab]);

  // فحص حالة قاعدة البيانات دورياً + جلب اسم المشروع
  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      if (document.hidden) return; // لا داعي للفحص والنافذة مخفية
      if (navigator.onLine === false) {
        if (!cancelled) setHealth((prev) => ({ ...prev, status: 'down', latency: null }));
        return;
      }
      const t0 = performance.now();
      try {
        const raw = await getSystemHealth();
        const res = raw?.data && !Array.isArray(raw.data) ? raw.data : raw;
        if (cancelled) return;
        if (res?.success === false || res?.db === false) {
          setHealth((prev) => ({ ...prev, status: 'down', latency: null }));
          return;
        }
        const latency = Math.round(performance.now() - t0);
        const backendVersion = res?.backend_version || res?.version || '';
        setHealth({ status: latency > SLOW_MS ? 'slow' : 'ok', latency, backendVersion });
        if (res?.project_name) {
          setBrand((prev) => ({ ...prev, name: res.project_name }));
        }
      } catch {
        if (!cancelled) setHealth((prev) => ({ ...prev, status: 'down', latency: null }));
      }
    };

    check();
    const timer = setInterval(check, HEALTH_POLL_MS);
    const onNet = () => check();
    window.addEventListener('online', onNet);
    window.addEventListener('offline', onNet);

    // تحديث الاسم/الشعار فور حفظ الإعدادات
    const onSettings = (e) => {
      const d = e?.detail || {};
      setBrand({ name: d.project_name || '', logo: d.logo_data || '' });
    };
    window.addEventListener('system-settings-updated', onSettings);

    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('online', onNet);
      window.removeEventListener('offline', onNet);
      window.removeEventListener('system-settings-updated', onSettings);
    };
  }, []);

  const toggleMenu = (id, e) => {
    e.stopPropagation();
    setOpenMenus(prev => ({ ...prev, [id]: !prev[id] }));
  };

const filteredNavItems = NAV_ITEMS.reduce((acc, item) => {
    if (item.permission && !hasPermission(item.permission)) {
      return acc;
    }

    if (item.children && item.children.length > 0) {
      const allowedChildren = item.children.filter(
        (child) => !child.permission || hasPermission(child.permission)
      );

      if (allowedChildren.length === 0) {
        return acc;
      }

      acc.push({ ...item, children: allowedChildren });
      return acc;
    }

    acc.push(item);
    return acc;
  }, []);

  const projectName = brand.name || DEFAULT_NAME;
  const projectInitial = Array.from(projectName.trim())[0] || 'P';
  const statusMeta = STATUS_META[health.status] || STATUS_META.checking;
  const formattedVersion = health.backendVersion
    ? health.backendVersion.startsWith('v')
      ? health.backendVersion
      : `v${health.backendVersion}`
    : '';
  const statusTitle = [
    health.status === 'ok' || health.status === 'slow'
      ? `${statusMeta.text} (${health.latency}ms)`
      : statusMeta.text,
    formattedVersion ? `Backend ${formattedVersion}` : '',
  ]
    .filter(Boolean)
    .join(' • ');

  return (
    <aside
      className={`${
        isCollapsed ? 'w-20' : 'w-64'
      } ${theme.bgSecondary} border-l ${theme.border} flex flex-col justify-between select-none shadow-2xl transition-all duration-300 ease-in-out`}
    >
      {/* 1. أعلى السايدبار */}
      <div className={`p-4 border-b ${theme.border} flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'}`}>
        {!isCollapsed && (
          <div className="flex min-w-0 items-center gap-2 overflow-hidden transition-all duration-300">
            {brand.logo ? (
              <img
                src={brand.logo}
                alt={projectName}
                className="w-8 h-8 rounded-lg object-contain shrink-0"
              />
            ) : (
              <div className={`w-8 h-8 rounded-lg ${theme.accentBg} flex items-center justify-center font-bold text-white text-base shadow-lg ${theme.accentShadow} shrink-0`}>
                {projectInitial}
              </div>
            )}
            <span
              className={`font-bold text-sm tracking-wide ${theme.textPrimary} truncate`}
              title={projectName}
            >
              {projectName}
            </span>
          </div>
        )}

        <button
          onClick={() => setIsCollapsed(!isCollapsed)}
          className={`p-1.5 rounded-lg ${theme.bgBadge} ${theme.textSecondary} hover:${theme.accentText} hover:bg-indigo-500/10 transition shadow-sm shrink-0`}
          title={isCollapsed ? 'توسيع القائمة' : 'طّي القائمة'}
        >
          {isCollapsed ? <PanelRightOpen className={`w-5 h-5 ${theme.accentText}`} /> : <PanelRightClose className="w-5 h-5" />}
        </button>
      </div>

      {/* 2. عناصر القائمة */}
      <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
        {filteredNavItems.map((item) => {
          const IconComponent = item.icon;
          const hasChildren = item.children && item.children.length > 0;
          const isOpen = openMenus[item.id];
          const isActive = activeTab === item.id;
          const isChildActive = hasChildren && item.children.some(c => c.id === activeTab);

          return (
            <div key={item.id} className="flex flex-col">
              {/* العنصر الرئيسي */}
              <button
                onClick={() => {
                  if (hasChildren) {
    setOpenMenus(prev => ({ ...prev, [item.id]: !prev[item.id] }));
    setActiveTab(item.children[0].id);
  } else {
    setActiveTab(item.id);
  }
                }}
                title={isCollapsed ? item.title : ''}
                className={`w-full flex items-center ${
                  isCollapsed ? 'justify-center px-0' : 'justify-between px-3.5'
                } py-2.5 rounded-xl font-medium transition-all duration-150 text-xs ${
                  isActive && !hasChildren
                    ? `${theme.accentBg} text-white font-bold shadow-md ${theme.accentShadow}`
                    : isChildActive 
                      ? `${theme.bgBadge} ${theme.accentText} font-bold`
                      : `${theme.textSecondary} ${theme.accentHover}`
                }`}
              >
                <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'gap-3'}`}>
                  {IconComponent && (
                    <IconComponent className={`w-5 h-5 ${isActive && !hasChildren ? 'text-white' : theme.accentText} shrink-0`} />
                  )}
                  {!isCollapsed && <span className="whitespace-nowrap">{item.title}</span>}
                </div>

                {!isCollapsed && (
                  <div className="flex items-center gap-1.5">
                    {item.shortcut && !hasChildren && (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${isActive ? 'bg-black/20 text-white font-bold' : `${theme.bgBadge} ${theme.textSecondary}`}`}>
                        {item.shortcut}
                      </span>
                    )}
                    {hasChildren && (
                      <ChevronDown 
                        className={`w-4 h-4 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''} ${theme.accentText}`}
                        onClick={(e) => toggleMenu(item.id, e)}
                      />
                    )}
                  </div>
                )}
              </button>

              {/* القائمة الفرعية المنسدلة */}
              {hasChildren && !isCollapsed && (
                <div 
                  className={`grid transition-all duration-300 ease-in-out overflow-hidden ${
                    isOpen ? 'grid-rows-[1fr] opacity-100 mt-1' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden pr-4 space-y-1 border-r-2 border-indigo-500/30 mr-4">
                    {item.children.map((child) => {
                      const isChildActive = activeTab === child.id;
                      return (
                        <button
                          key={child.id}
                          onClick={() => setActiveTab(child.id)}
                          className={`w-full flex items-center px-3 py-2 rounded-lg text-xs transition-all duration-150 ${
                            isChildActive
                              ? 'bg-indigo-600 text-white font-bold shadow-sm'
                              : `${theme.textSecondary} hover:bg-slate-800 hover:text-white`
                          }`}
                        >
                          <span>{child.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* 3. تذييل السايدبار: حالة الاتصال الفعلية بقاعدة البيانات */}
      <div
        className={`p-3 border-t ${theme.border} text-[11px] flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'} ${theme.textSecondary}`}
        role="status"
        aria-live="polite"
      >
        {!isCollapsed ? (
          <>
            <span className="flex min-w-0 items-center gap-1.5" title={statusTitle}>
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${statusMeta.dot} ${statusMeta.pulse ? 'animate-pulse' : ''}`}
              ></span>
              <span className="truncate">{statusMeta.text}</span>
            </span>
            <span className="flex items-center gap-1.5 font-mono shrink-0">
              {formattedVersion && (
                <span className={`${theme.textSecondary} opacity-80`} title={`Backend ${formattedVersion}`}>
                  {formattedVersion}
                </span>
              )}
              {health.latency !== null && health.status !== 'down' && (
                <span className={`${theme.accentText}`}>{health.latency}ms</span>
              )}
            </span>
          </>
        ) : (
          <span
            className={`w-2.5 h-2.5 rounded-full ${statusMeta.dot} ${statusMeta.pulse ? 'animate-pulse' : ''}`}
            title={statusTitle}
          ></span>
        )}
      </div>
    </aside>
  );
}