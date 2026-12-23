import { createContext } from 'react';

// null marks a mounted, inactive source tab. It keeps its draft but releases keyboard shortcuts.
export const BarcodeTab = createContext(null);

export function barcodeSnapshot(id, general, packages, index, selected) {
  return {
    id: Number(id) || null,
    name: general.name,
    code: general.code,
    index,
    selected,
    packages: packages.map((p) => ({
      id: Number(p.id) || null,
      uid: p.uid,
      unit: p.unitName,
      price: p.sell,
      barcodes: [...new Set(p.barcodes.filter((v) => typeof v === 'string' && v.trim()))],
    })),
  };
}

export function registeredCodes(pkg) {
  return pkg?.barcodes?.length ? pkg.barcodes : pkg?.barcode ? [pkg.barcode] : [];
}
