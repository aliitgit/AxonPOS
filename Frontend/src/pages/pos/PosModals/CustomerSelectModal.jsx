import { hasPermission } from '../../../utils/permissionHelper';
import React, { useState, useMemo } from 'react';
import { X, Search, Check, UserRound } from 'lucide-react';
import { createCustomer } from '../../../api/customers/customersapi';

export default function CustomerSelectModal({
  isOpen,
  onClose,
  customers,
  setCustomers,
  selectedCustomerId,
  setSelectedCustomerId,
  showToast
}) {
  const canCreate = hasPermission('MANAGE_CUSTOMERS') || hasPermission('ADD_CUSTOMERS');
  const [searchQuery, setSearchQuery] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  // تصفية الزبائن حسب البحث الذكي
  const filteredCustomers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return customers;
    return customers.filter(c => 
      c.name.toLowerCase().includes(query) || 
      (c.phone && c.phone.includes(query))
    );
  }, [customers, searchQuery]);

  // الضغط على Enter لحفظ زبون جديد سريعا أو اختيار المطابق
  const handleKeyDown = async (e) => {
    if (e.key === 'Enter' && !isAdding && !e.repeat) {
      e.preventDefault();
      const trimmed = searchQuery.trim();
      if (!trimmed) return;

      // تحقق إذا كان الاسم موجوداً مسبقاً
      const existing = customers.find(c => c.name.toLowerCase() === trimmed.toLowerCase());
      if (existing) {
        setSelectedCustomerId(existing.id);
        onClose();
        return;
      }

      if (!canCreate) return;
      if (trimmed.length > 150) return showToast('اسم الزبون أطول من 150 حرفاً', 'error');
      try {
        setIsAdding(true);
        const res = await createCustomer({
          name: trimmed,
          phone: null,
          address: null,
          is_permanent: false
        });

        if (res && res.id) {
          const newCust = {
            id: res.id,
            name: trimmed,
            phone: null,
            address: null,
            is_permanent: false
          };
          setCustomers(prev => [...prev, newCust]);
          setSelectedCustomerId(res.id);
          showToast(`تمت إضافة واختيار الزبون: ${trimmed}`);
          setSearchQuery('');
          onClose();
        }
      } catch (err) {
        console.error('فشل حفظ الزبون السريع:', err);
        showToast(err.message || 'فشل حفظ الزبون الجديد', 'error');
      } finally {
        setIsAdding(false);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[180] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl" dir="rtl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between bg-slate-950 px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <UserRound className="h-5 w-5 text-teal-400" />
            <h2 className="text-base font-extrabold">{canCreate ? 'اختيار أو إضافة زبون سريع' : 'اختيار زبون'}</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-slate-300 transition hover:bg-white/10 hover:text-white cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="relative">
            <Search className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isAdding}
              placeholder={canCreate ? 'ابحث عن زبون أو اكتب اسماً واضغط Enter للحفظ...' : 'ابحث باسم الزبون أو هاتفه'}
              autoFocus
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pr-10 pl-4 text-xs font-bold text-slate-800 outline-none focus:border-teal-500 focus:bg-white focus:ring-4 focus:ring-teal-500/10"
            />
          </div>
          {canCreate && <p className="text-[10px] text-slate-400 px-1">
            💡 نصيحة: اكتب اسم الزبون الجديد واضغط <kbd className="bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded font-mono text-[9px]">Enter</kbd> لحفظه وإضافته فوراً للقائمة.
          </p>}

          <div className="max-h-64 overflow-y-auto space-y-1.5 pt-1">
            {filteredCustomers.map(cust => {
              const isSelected = cust.id === selectedCustomerId;
              return (
                <div
                  key={cust.id}
                  onClick={() => {
                    setSelectedCustomerId(cust.id);
                    onClose();
                  }}
                  className={`flex items-center justify-between rounded-xl p-3 text-xs font-bold transition cursor-pointer ${
                    isSelected 
                      ? 'bg-teal-50 border border-teal-200 text-teal-900' 
                      : 'bg-slate-50/70 border border-slate-100 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${isSelected ? 'bg-teal-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                      <UserRound className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="font-extrabold">{cust.name}</p>
                      {cust.phone && <p className="text-[10px] font-normal text-slate-400 font-mono mt-0.5">{cust.phone}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {cust.is_permanent && (
                      <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[9px] font-bold text-amber-700 border border-amber-200">
                        دائمي
                      </span>
                    )}
                    {isSelected && <Check className="h-4 w-4 text-teal-600" />}
                  </div>
                </div>
              );
            })}
            {filteredCustomers.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">
                لا يوجد زبون مطابق. {canCreate && <>اضغط <kbd className="bg-slate-100 border border-slate-200 px-1 py-0.5 rounded font-mono text-[9px]">Enter</kbd> لإضافة "{searchQuery}" كزبون جديد.</>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
