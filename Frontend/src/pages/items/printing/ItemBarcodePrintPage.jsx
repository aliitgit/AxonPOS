import React, { useEffect, useMemo, useState } from 'react';
import { Barcode, ArrowRight } from 'lucide-react';
import ThemedPage from '../../constants/ThemedPage';
import { getItemById } from '../../../api/items/itemapi';
import { getSystemSettings } from '../../../api/settings/systemSettingsApi';
import LabelPrintPanel from '../../settings/printing/LabelPrintPanel';
import { Field, input, block, button } from '../../../components/printing/labels/LabelCustomizationPanel';
import { registeredCodes } from './barcodeTab';

async function getPackages(id) {
  const response = await getItemById(id);
  const item = response?.item ?? response?.items?.find((i) => Number(i.id) === id);
  if (!item || Number(item.id) !== id || !Array.isArray(item.packagings))
    throw Error('تعذّر التحقق من تسجيل المادة.');
  return item.packagings;
}
function registered(packages, pkg, barcode) {
  return (
    !!pkg.id && !!barcode && registeredCodes(packages?.find((p) => Number(p.id) === pkg.id)).includes(barcode)
  );
}

export default function ItemBarcodePrintPage({ data, onClose }) {
  const [index, setIndex] = useState(data.index);
  const [codes, setCodes] = useState(data.selected ? { [data.index]: data.selected } : {});
  const [saved, setSaved] = useState(null);
  const [project, setProject] = useState(null);
  const [revoked, setRevoked] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const pkg = data.packages[index];
  const barcode = codes[index] ?? pkg.barcodes[0] ?? '';
  const reset = () => {
    setName('');
    setPrice('');
  };
  useEffect(() => {
    let live = true;
    setFailed(false);
    if (data.id)
      getPackages(data.id)
        .then((list) => {
          if (live) setSaved(list);
        })
        .catch(() => {
          if (live) setFailed(true);
        });
    getSystemSettings()
      .then((res) => {
        if (live) setProject((res?.data ?? res)?.settings || {});
      })
      .catch(() => {
        if (live) setProject({});
      });
    return () => {
      live = false;
    };
  }, [data.id, attempt]);

  const item = useMemo(
    () => ({
      id: data.id,
      name: name.trim() || data.name,
      code: data.code,
      unit: pkg.unit,
      packagingId: pkg.id,
      barcode,
      registered: registered(saved, pkg, barcode),
      price: price === '' ? pkg.price : Number(price),
    }),
    [data, pkg, barcode, saved, price, name],
  );
  const verify = async (needsCode) => {
    const fresh = await getPackages(data.id);
    if (needsCode && !registered(fresh, pkg, barcode)) {
      setRevoked(true);
      setSaved(fresh);
      throw Error('لم يعد الباركود مسجلاً لهذه التعبئة. حدّث المادة أولاً.');
    }
  };
  return (
    <ThemedPage className="flex h-full flex-col gap-2 p-2">
      <header className="flex items-center gap-3 rounded-xl border border-page-border bg-page-panel px-3 py-2">
        <Barcode className="shrink-0 text-page-accent-text" size={26} />
        <div className="min-w-0 flex-1">
          <h1 className="text-sm font-extrabold">طباعة باركود المادة</h1>
          <div className="truncate text-xs text-page-secondary">
            {data.name || 'مادة جديدة'} · {pkg.unit || 'تعبئة ' + (index + 1)}{' '}
            {data.code && (
              <>
                {' '}
                · <bdi>{data.code}</bdi>
              </>
            )}
          </div>
        </div>
        <button type="button" className={button} onClick={onClose}>
          <ArrowRight size={15} />
          رجوع
        </button>
      </header>
      <LabelPrintPanel
        {...{ project, item, onClose, verify }}
        onReset={reset}
        registrationError={
          failed
            ? 'تعذّر التحقق من تسجيل المادة. أعد المحاولة.'
            : revoked && !item.registered
              ? 'لم يعد الباركود مسجلاً لهذه التعبئة. حدّث المادة أولاً.'
              : data.id && !saved
                ? 'جارٍ التحقق من تسجيل المادة…'
                : ''
        }
        notice={price !== '' ? 'سعر العرض المخصص لهذا الليبل فقط.' : ''}
      >
        <section className={block + ' space-y-2'}>
          {failed && (
            <button type="button" className={button} onClick={() => retry((n) => n + 1)}>
              تعذّر التحقق · إعادة المحاولة
            </button>
          )}
          <div className="grid grid-cols-2 items-end gap-2">
            <Field title="التعبئة">
              <select
                className={input}
                value={index}
                onChange={(e) => {
                  setIndex(Number(e.target.value));
                  reset();
                }}
              >
                {data.packages.map((p, i) => (
                  <option key={i} value={i}>
                    {p.unit || 'تعبئة ' + (i + 1)}
                  </option>
                ))}
              </select>
            </Field>
            <div className="min-w-0 text-xs text-page-secondary">
              سعر البيع الأصلي
              <div className="mt-1 flex h-9 items-center truncate rounded-lg bg-page-accent-soft px-2 text-sm font-bold text-page-accent-text">
                {Number.isFinite(pkg.price)
                  ? pkg.price.toLocaleString('en-US', { maximumFractionDigits: 4 }) + ' د.ع'
                  : 'غير محدد'}
              </div>
            </div>
          </div>
          <Field title="الباركود الحالي">
            <select
              className={input + ' font-mono'}
              dir="ltr"
              value={barcode}
              disabled={!pkg.barcodes.length}
              onChange={(e) => setCodes({ ...codes, [index]: e.target.value })}
            >
              {!pkg.barcodes.length && <option value="">بدون باركود</option>}
              {pkg.barcodes.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </Field>
          <details>
            <summary className="cursor-pointer py-1 text-xs font-bold text-page-accent-text">
              اسم وسعر مخصصان للطباعة فقط
            </summary>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <Field title="اسم العرض">
                <input
                  className={input}
                  maxLength={250}
                  placeholder={data.name}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field title="سعر العرض (د.ع)">
                <input
                  className={input}
                  dir="ltr"
                  type="number"
                  min="0"
                  step="any"
                  placeholder={String(pkg.price)}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </Field>
            </div>
          </details>
        </section>
      </LabelPrintPanel>
    </ThemedPage>
  );
}
