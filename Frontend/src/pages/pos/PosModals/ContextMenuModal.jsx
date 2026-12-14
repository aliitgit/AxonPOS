import React from 'react';
import { X, Layers } from 'lucide-react';

// ملاحظة: هذه الواجهة تعرض فقط ما يرسله الـ Backend.
// pkg.available_quantity = الرصيد المتوفر بوحدات التعبئة (محسوب في الخادم)، ولا يوجد أي حساب أو تقسيم هنا.
export default function ContextMenuModal({ contextMenu, setContextMenu, formatMoney }) {
  if (!contextMenu || !contextMenu.item) return null;

  const item = contextMenu.item;
  const packagings = Array.isArray(item.packagings)
    ? [...item.packagings].sort((a, b) => Number(a.tier_level ?? 0) - Number(b.tier_level ?? 0))
    : [];

  return (
    <div
      className="fixed inset-0 z-[150]"
      onClick={() => setContextMenu(null)}
      onContextMenu={(event) => { event.preventDefault(); setContextMenu(null); }}
    >
      <div
        className="absolute w-[min(330px,calc(100vw-24px))] rounded-3xl border border-slate-200 bg-white p-5 text-right shadow-2xl animate-fade-in"
        style={{ left: contextMenu.x, top: contextMenu.y }}
        onClick={(event) => event.stopPropagation()}
      >
        {/* رأس المودل */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-black text-slate-900">{item.name}</h3>
            <p className="mt-0.5 text-[10px] font-semibold text-slate-400">تفاصيل المخزون والأصناف · كلك يمين</p>
          </div>
          <button
            type="button"
            onClick={() => setContextMenu(null)}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between mt-3 mb-2">
          <p className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-indigo-600" />
            تفاصيل التعبئات والتكلفة
          </p>
        </div>

        <div className="max-h-[520px] space-y-2 overflow-y-auto pr-0.5">
          {packagings.map((pkg) => (
            <div key={pkg.id ?? pkg.tier_level} className="flex flex-col gap-1 rounded-2xl border border-slate-100 bg-slate-50/70 p-3 transition hover:border-slate-200">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-slate-700">{pkg.unit_name || `التعبئة ${pkg.tier_level ?? ''}`}</span>
                <span className="font-mono text-xs font-black text-indigo-600">
                  {pkg.sell_price ? `${formatMoney(pkg.sell_price)} د.ع` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between text-[12px] text-slate-500 border-t border-slate-200/60 pt-1.5 mt-0.5">
                <span>
                  المخزون المتوفر:{' '}
                  <strong className="font-mono text-[15px] text-slate-800">
                    {pkg.available_quantity === undefined || pkg.available_quantity === null
                      ? '—'
                      : formatMoney(pkg.available_quantity)}
                  </strong>
                </span>
                <span>
                  التكلفة:{' '}
                  <strong className="font-mono text-slate-800">
                    {pkg.cost_price ? `${formatMoney(pkg.cost_price)} د.ع` : '—'}
                  </strong>
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}