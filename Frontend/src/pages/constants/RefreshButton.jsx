import { createPortal } from 'react-dom';
import { useContext, useEffect, useState } from 'react';
import { CircleCheck, CircleAlert, RotateCw } from 'lucide-react';
import { PageRefresh } from './pageRefresh';

export default function RefreshButton({ onRefresh }) {
  const handlers = useContext(PageRefresh);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [notice, setNotice] = useState(null);
  const failed = notice === 'error';

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), failed ? 4000 : 2200);
    return () => window.clearTimeout(timer);
  }, [notice, failed]);

  const handleRefreshData = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setNotice(null);
    try {
      const tasks = onRefresh ? [onRefresh] : [...handlers];
      const results = await Promise.allSettled(tasks.map(async (refresh) => refresh()));
      if (results.some((result) => result.status === 'rejected')) {
        setNotice('error');
      } else if (results.length && results.every((result) => result.value !== false)) {
        setNotice('success');
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={handleRefreshData}
        disabled={isRefreshing}
        aria-label="تحديث بيانات الصفحة"
        aria-busy={isRefreshing}
        className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10 hover:text-white flex items-center justify-center transition shadow-sm active:scale-95 disabled:cursor-wait"
        title={isRefreshing ? 'جارٍ تحديث البيانات' : 'تحديث بيانات الصفحة'}
      >
        <RotateCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-indigo-400' : ''}`} />
      </button>
      {notice && createPortal(
        <div
          dir="rtl"
          role={failed ? 'alert' : 'status'}
          className={`pointer-events-none fixed top-3 left-1/2 z-[9999] flex -translate-x-1/2 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold text-white shadow-lg ${failed ? 'bg-rose-700' : 'bg-emerald-700'}`}
        >
         
          {failed ? 'تعذر تحديث بعض البيانات' : 'تم تحديث البيانات بنجاح'}
           {failed ? <CircleAlert size={18} /> : <CircleCheck size={18} />}
        </div>,
        document.body
      )}
    </>
  );
}
