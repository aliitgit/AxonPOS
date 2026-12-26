import { Minus, Square, X } from 'lucide-react';

export const logo = import.meta.env.BASE_URL + 'img/AxonPOS.ico';
export function TitleBar() {
  const controls = window.axonWindow;
  return (
    <header
      className="flex h-11 shrink-0 items-center justify-between bg-slate-950/25 px-5 text-sm font-bold text-white"
      style={{ WebkitAppRegion: 'drag' }}
    >
      <div className="flex items-center gap-3">
        <img width="25" src={logo} alt="" />
        <bdi>Axon POS</bdi>
        <span className="opacity-75">إعداد النظام</span>
      </div>
      {controls && (
        <div dir="ltr" className="flex" style={{ WebkitAppRegion: 'no-drag' }}>
          {[
            [X, 'إغلاق', controls.close],
            [Square, 'تكبير أو استعادة', controls.toggleMaximize],
            [Minus, 'تصغير', controls.minimize],
          ].map(([Icon, label, action]) => (
            <button
              key={label}
              aria-label={label}
              onClick={() => action()}
              className="rounded-lg p-3 hover:bg-white/10 first:hover:bg-rose-600"
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
