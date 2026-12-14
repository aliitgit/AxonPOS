import React, { useEffect, useMemo, useRef, useId } from 'react';
import { Search, Plus, X, Loader2 } from 'lucide-react';

const normalize = v => String(v??'').toLowerCase().normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/[ى]/g,'ي').replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).trim();
const fmt = v => v==null || v==='' || !Number.isFinite(Number(v))?'—':Number(v).toLocaleString('en-US',{maximumFractionDigits:2});
export default function SmartItemSearchBar({inputRef,catalogItems,searchQuery,onSearchQueryChange,searchOpen,onSearchOpenChange,highlightedIdx,onHighlightedIdxChange,onSelectItem,loadingInit,disabled}) {
  const root=useRef(null), menuId=useId();
  const index=useMemo(()=>catalogItems.map(item=>({item, fields:[item.name,item.code,item.barcode,item.category_name,item.supplier_name,...(Array.isArray(item.codes)?item.codes.map(c=>typeof c==='string'?c:c.code_value):[])].map(normalize), packages:(Array.isArray(item.packagings)?item.packagings:[]).filter(p=>Number(p.id)>0)})),[catalogItems]);
  const results=useMemo(()=>{
    const q=normalize(searchQuery); if(!q)return [];
    const tokens=q.split(/\s+/), matches=[];
    for(const {item,fields,packages} of index){
      const base=fields.join(' '); const group=[];
      for(const pkg of packages){
        const barcode=normalize(pkg.barcode), packText=[barcode,normalize(pkg.unit_name),normalize(pkg.code)].join(' ');
        if(!tokens.every(t=>(base+' '+packText).includes(t)))continue;
        const score=barcode===q?100:fields.some(f=>f===q)?80:barcode.includes(q)&&barcode?65:fields[0]?.startsWith(q)?55:30;
        group.push({item,pkg,score:score+(pkg.is_default_sale?1:0)});
      }
      matches.push(...group);
    }
    return matches.sort((a,b)=>b.score-a.score).slice(0,60);
  },[index,searchQuery]);
  const open=searchOpen&&!!searchQuery.trim()&&!disabled;
  const active=Math.min(highlightedIdx,Math.max(0,results.length-1));
  useEffect(()=>{const outside=e=>{if(!root.current?.contains(e.target))onSearchOpenChange(false);};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[onSearchOpenChange]);
  useEffect(()=>{if(open)document.getElementById(`${menuId}-${active}`)?.scrollIntoView({block:'nearest'});},[open,active,menuId]);
  function keydown(e){
    if(e.key==='Escape'){e.preventDefault();onSearchOpenChange(false);return;}
    if(!results.length)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();onSearchOpenChange(true);onHighlightedIdxChange(open?(active+(e.key==='ArrowDown'?1:-1)+results.length)%results.length:0);}
    if(e.key==='Enter'){e.preventDefault();if(!open){onSearchOpenChange(true);return;}const hit=results[active];if(hit)onSelectItem(hit.item,hit.pkg.id);}
  }
  return <section ref={root} className="relative z-20 shrink-0 rounded-xl border border-slate-200 bg-white p-2">
    <div className="flex items-center gap-2">
      <div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-teal-700"/><input ref={inputRef} role="combobox" aria-label="بحث المواد" aria-expanded={open} aria-controls={menuId} aria-activedescendant={open&&results.length?`${menuId}-${active}`:undefined} autoComplete="off" disabled={disabled||loadingInit} value={searchQuery} onFocus={()=>onSearchOpenChange(true)} onChange={e=>{onSearchQueryChange(e.target.value);onHighlightedIdxChange(0);onSearchOpenChange(true);}} onKeyDown={keydown} placeholder="ابحث بالاسم، الكود، الباركود، الصنف أو المورد..." className="h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] pr-9 pl-9 text-sm font-semibold text-slate-900 outline-none focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-600/10 disabled:opacity-60"/>{searchQuery&&<button type="button" aria-label="مسح البحث" onClick={()=>{onSearchQueryChange('');onSearchOpenChange(false);inputRef.current?.focus();}} className="absolute left-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-200"><X className="h-4 w-4"/></button>}</div>
      {loadingInit?<Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-700"/>:<kbd className="hidden rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-500 sm:block">F2</kbd>}
      <span className="hidden whitespace-nowrap text-[11px] text-slate-500 lg:block">↑ ↓ للتنقل · Enter للإضافة</span>
    </div>
    {open&&<div className="absolute inset-x-2 top-full z-40 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"><div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-500"><span>المادة / التعبئة</span>
    <span>{results.length} نتيجة · الرصيد المسجل</span></div><div id={menuId} role="listbox" className="max-h-[min(44vh,360px)] overflow-y-auto overscroll-contain">{results.length===0?
      <div className="p-5 text-center text-xs text-slate-500">لا توجد تعبئة قابلة للإضافة تطابق البحث.</div>:results.map(({item,pkg},i)=><button key={`${item.warehouse_id ?? 'w'}-${item.id}-${pkg.id}`} id={`${menuId}-${i}`} role="option" aria-selected={i===active} type="button" onMouseEnter={()=>onHighlightedIdxChange(i)} onClick={()=>onSelectItem(item,pkg.id)} className={`grid w-full grid-cols-[minmax(0,1.6fr)_minmax(65px,.6fr)_minmax(80px,.7fr)_auto] items-center gap-2 border-b border-slate-100 px-3 py-2 text-right text-xs ${i===active?'bg-teal-50 ring-1 ring-inset ring-teal-200':'hover:bg-slate-50'}`}>
        <div className="min-w-0"><div className="truncate font-bold text-slate-900" title={item.name}>{item.name}</div><div className="truncate text-[10px] text-slate-500">{[item.code,item.category_name,item.supplier_name].filter(Boolean).join(' · ')||'—'}</div>
        </div>
        <div>
          <div className="font-semibold text-slate-800">{pkg.unit_name||'وحدة'}

          </div>
        
<div className="text-[10px] text-slate-500">
  {item.warehouse_name ? `${item.warehouse_name} · ` : ''}رصيد: {fmt(item.quantity)}
</div>
        </div>

        <div className="text-left font-bold tabular-nums text-slate-900">{fmt(pkg.sell_price)} 
          <span className="text-[10px] font-normal text-slate-500">د.ع</span></div><span className={`flex h-7 w-7 items-center justify-center rounded-md ${i===active?'bg-teal-700 text-white':'bg-slate-100 text-slate-600'}`}><Plus className="h-4 w-4"/></span></button>)}
          </div>
          </div>}
  </section>;
}
