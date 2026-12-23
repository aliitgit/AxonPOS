import React, { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize } from 'lucide-react';
import { labelOverflows } from '../../../../electron/printing/labelOverflow';
import { button } from './LabelCustomizationPanel';

export default function LabelPreview({ result, onMeasured, sample }) {
  const area = useRef();
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setBounds(entry.contentRect));
    observer.observe(area.current);
    return () => observer.disconnect();
  }, []);
  const width = ((result?.options.width || 50) * 96) / 25.4,
    height = ((result?.options.height || 30) * 96) / 25.4;
  const fit = Math.max(0.1, Math.min((bounds.width - 40) / width, (bounds.height - 40) / height, 5));
  const scale = zoom ?? fit;
  const change = (n) => setZoom(Math.min(10, Math.max(0.1, scale * n)));
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-page-border bg-page-panel">
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-page-border p-2 text-xs font-bold">
        <span>
          {sample ? 'ليبل تجريبي' : 'معاينة الليبل'}{' '}
          {result && (
            <bdi dir="ltr" className="ms-1 text-page-accent-text">
              {result.options.width} × {result.options.height} mm
            </bdi>
          )}
        </span>
        <div dir="ltr" className="flex items-center gap-1">
          <button type="button" className={button} title="تصغير" onClick={() => change(0.8)}>
            <ZoomOut size={15} />
          </button>
          <span className="w-11 text-center tabular-nums">{Math.round(scale * 100)}%</span>
          <button type="button" className={button} title="تكبير" onClick={() => change(1.25)}>
            <ZoomIn size={15} />
          </button>
          <button type="button" className={button} title="ملاءمة" onClick={() => setZoom(null)}>
            <Maximize size={15} />
          </button>
        </div>
      </div>
      <div
        ref={area}
        dir="ltr"
        className="flex min-h-0 flex-1 overflow-auto bg-page-subtle"
        style={{
          backgroundImage: 'radial-gradient(#8091aa40 1px,transparent 1px)',
          backgroundSize: '14px 14px',
        }}
      >
        {result && (
          <div
            className="m-auto shrink-0 overflow-hidden bg-white shadow-lg"
            style={{ width: width * scale, height: height * scale }}
          >
            <iframe
              key={result.version}
              sandbox="allow-same-origin"
              tabIndex={-1}
              title="معاينة الليبل"
              scrolling="no"
              srcDoc={result.html}
              className="pointer-events-none origin-top-left border-0"
              style={{
                width: Math.ceil(width),
                height: Math.ceil(height),
                transform: 'scale(' + scale + ')',
              }}
              onLoad={async (ev) => {
                const doc = ev.currentTarget.contentDocument;
                if (!doc?.querySelector('article')) return;
                try {
                  await Promise.all([doc.fonts.ready, ...Array.from(doc.images, (i) => i.decode())]);
                  if (doc.defaultView)
                    onMeasured(
                      result,
                      labelOverflows(doc)
                        ? 'المحتوى يتجاوز الليبل. قلّل حجم الخط أو الهوامش أو زد عدد أسطر النص.'
                        : '',
                    );
                } catch {
                  onMeasured(result, 'تعذّر تحميل صورة الشعار.');
                }
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
