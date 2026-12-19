import { usePageData } from '../constants/pageRefresh';
import React, { useRef, useId, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Check,
  Ellipsis,
  Loader2,
  Package,
  Receipt,
  Save,
  Settings,
  ShieldCheck,
  Truck,
  Users,
  Warehouse,
  LayoutGrid,
  CheckSquare,
} from 'lucide-react';
import {
  getPermissions,
  getUserPermissions,
  updateUserPermissions,
} from '../../api/permissions/permissionsapi';
import {
  getUserWarehouses,
  updateUserWarehouses,
} from '../../api/warehouses/userwarehousesapi';
import ThemedPage from '../constants/ThemedPage';

const GROUPS = [
  {
    id: 'sales',
    title: 'المبيعات والكاشير',
    icon: Receipt,
    match: /(?:^|_)(?:SALES?|POS|CASHIER|INVOICES?|VOUCHERS?)(?:_|$)/,
  },
  {
    id: 'warehouses',
    title: 'المخازن',
    icon: Warehouse,
    match: /(?:^|_)(?:WAREHOUSES?|STOCK|INVENTORY)(?:_|$)/,
  },
  {
    id: 'reports',
    title: 'التقارير والكشوفات',
    icon: BarChart3,
    match: /(?:^|_)(?:REPORTS?|CASHBOX|STATEMENTS?)(?:_|$)/,
  },
  {
    id: 'items',
    title: 'المواد والأصناف',
    icon: Package,
    match: /(?:^|_)(?:ITEMS?|MATERIALS?|PRODUCTS?|CATEGOR(?:Y|IES)|UNITS?)(?:_|$)/,
  },
  {
    id: 'suppliers',
    title: 'الموردون',
    icon: Truck,
    match: /(?:^|_)SUPPLIERS?(?:_|$)/,
  },
  {
    id: 'users',
    title: 'المستخدمون والصلاحيات',
    icon: Users,
    match: /(?:^|_)(?:USERS?|ROLES?|PERMISSIONS?)(?:_|$)/,
  },
  {
    id: 'settings',
    title: 'الإعدادات',
    icon: Settings,
    match: /(?:^|_)(?:SETTINGS?|BACKUPS?)(?:_|$)/,
  },
  { id: 'other', title: 'صلاحيات أخرى', icon: Ellipsis },
];

const GROUPS_BY_MATCH_PRIORITY = [
  GROUPS.find(({ id }) => id === 'reports'),
  ...GROUPS.filter(({ id }) => id !== 'reports'),
];

const secondaryButton =
  'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-page-border bg-page-panel px-3.5 text-xs font-bold text-page-secondary transition-colors hover:bg-page-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-page-accent disabled:cursor-not-allowed disabled:opacity-55';

const primaryButton =
  'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-page-accent px-4 text-xs font-bold text-page-on-accent transition-colors hover:bg-page-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-page-accent disabled:cursor-not-allowed disabled:opacity-55';

function selectedIn(options, selected) {
  return options.filter(({ id }) => selected.includes(id)).length;
}

function StatCard({ icon: Icon, label, value, hint }) {
  return (
    <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-page-muted">{label}</p>
          <p className="mt-2 text-xl font-extrabold tabular-nums text-page-primary">{value}</p>
          {hint ? <p className="mt-1 text-xs text-page-muted">{hint}</p> : null}
        </div>
        <span className="grid size-10 place-items-center rounded-xl bg-page-accent-soft text-page-accent-text">
          <Icon className="size-5" />
        </span>
      </div>
    </div>
  );
}

function PermissionList({
  title,
  options,
  selected,
  disabled,
  onChange,
  emptyMessage,
}) {
  const count = selectedIn(options, selected);
  const allSelected = options.length > 0 && count === options.length;

  const toggleAll = () => {
    const groupIds = new Set(options.map(({ id }) => id));
    onChange(
      allSelected
        ? selected.filter((id) => !groupIds.has(id))
        : [...new Set([...selected, ...groupIds])]
    );
  };

  return (
    <fieldset disabled={disabled} className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <legend className="text-sm font-extrabold text-page-primary">{title}</legend>
          <p className="mt-1 text-xs text-page-muted">
            {count} من {options.length} محددة
          </p>
        </div>

        {options.length > 0 && (
          <button type="button" onClick={toggleAll} className={secondaryButton}>
            <CheckSquare className="size-4" />
            {allSelected ? 'إلغاء تحديد المجموعة' : 'تحديد المجموعة'}
          </button>
        )}
      </div>

      {options.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-page-border bg-page-subtle px-4 py-10 text-center text-sm text-page-muted">
          {emptyMessage}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {options.map(({ id, label, code, isMain }) => {
            const checked = selected.includes(id);

            return (
              <label
                key={id}
                className={`group flex min-h-[88px] items-start gap-3 rounded-2xl border px-4 py-3 transition-all focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-page-accent ${
                  checked
                    ? 'border-page-accent/35 bg-page-accent-soft shadow-sm'
                    : 'border-page-border bg-page-panel hover:border-page-accent/30 hover:bg-page-hover'
                } ${disabled ? 'cursor-default' : 'cursor-pointer'}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    onChange(
                      checked
                        ? selected.filter((value) => value !== id)
                        : [...selected, id]
                    )
                  }
                  className="mt-1 size-4 shrink-0 accent-page-accent"
                />

                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 ">
                    <span className="text-sm font-semibold text-page-primary [overflow-wrap:anywhere]">
                      {label}
                    </span>
                    {isMain && (
                      <span className="rounded-lg bg-page-subtle px-2 py-0.5 text-[11px] font-bold text-page-muted">
                        رئيسي
                      </span>
                    )}
                  </span>

                  {code ? (
                    <bdi
                      dir="ltr"
                      className="mt-1 block text-right font-mono text-[11px] text-page-muted [overflow-wrap:anywhere]"
                    >
                      {code}
                    </bdi>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

export default function UserPermissions({
  user,
  onClose,
  onRoleSaved,
  onSaveSuccess,
}) {
  return (
    <ThemedPage className="px-3 py-4 sm:px-5 sm:py-5 lg:px-6 lg:py-6">
      <PermissionsEditor
        key={user?.id}
        user={user}
        onClose={onClose}
        onRoleSaved={onRoleSaved}
        onSaveSuccess={onSaveSuccess}
      />
    </ThemedPage>
  );
}

function PermissionsEditor({ user, onClose, onRoleSaved, onSaveSuccess }) {
  const id = useId();
  const userId = user?.id;
  const userName = user?.full_name || user?.username || 'المستخدم';

  const [initialAdmin] = useState(() => Number(user?.role_id) === 1);
  const [isAdmin, setIsAdmin] = useState(initialAdmin);
  const [permissions, setPermissions] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [selectedPermissions, setSelectedPermissions] = useState([]);
  const [selectedWarehouses, setSelectedWarehouses] = useState([]);
  const [activeGroupId, setActiveGroupId] = useState('sales');
  const [loadState, setLoadState] = useState('loading');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState(null);

  const edited = useRef(false);
  usePageData(async (current, background) => {
    if (!userId) return;

    await Promise.all([
      getPermissions(),
      getUserWarehouses(userId),
      initialAdmin ? null : getUserPermissions(userId),
    ])
      .then(([permissionResponse, warehouseResponse, userResponse]) => {
        if (!current()) return;

        const permissionRows = permissionResponse?.permissions ?? permissionResponse;
        const warehouseRows = warehouseResponse?.warehouses ?? warehouseResponse;
        const currentPermissions = Array.isArray(userResponse)
          ? userResponse
          : userResponse?.permissions ?? [];

        if (
          !Array.isArray(permissionRows) ||
          !Array.isArray(warehouseRows) ||
          !Array.isArray(currentPermissions)
        ) {
          throw new Error('Unexpected permissions or warehouses response');
        }

        setPermissions(permissionRows);
        setWarehouses(warehouseRows);
        if (background && edited.current) return;
        setSelectedPermissions(currentPermissions);
        setSelectedWarehouses(
          initialAdmin
            ? []
            : warehouseRows
                .filter((warehouse) => warehouse.has_access)
                .map((warehouse) => warehouse.warehouse_id)
        );
        setLoadState('ready');
      })
      .catch((error) => {
        if (!current()) return;
        if (background) throw error;
        setLoadState('error');
      });
  }, [userId, initialAdmin, loadAttempt]);

  const warehouseOptions = warehouses.map((warehouse) => ({
    id: warehouse.warehouse_id,
    label: warehouse.warehouse_name,
    code: warehouse.code,
    isMain: warehouse.is_main,
  }));

  const groupedOptions = new Map(GROUPS.map((group) => [group.id, []]));

  for (const permission of permissions) {
    const code = permission.code.toUpperCase();
    const group = GROUPS_BY_MATCH_PRIORITY.find((entry) => entry.match?.test(code));
    groupedOptions.get(group?.id ?? 'other').push({
      id: permission.code,
      label: permission.description || permission.code,
      code: permission.description ? permission.code : '',
    });
  }

  const groups = GROUPS.map((group) => ({
    ...group,
    options: groupedOptions.get(group.id),
  })).filter((group) => group.id === 'warehouses' || group.options.length > 0);

  const activeGroup = groups.find((group) => group.id === activeGroupId) ?? groups[0];

  const effectivePermissions = isAdmin
    ? permissions.map(({ code }) => code)
    : selectedPermissions;

  const effectiveWarehouses = isAdmin
    ? warehouseOptions.map(({ id }) => id)
    : selectedWarehouses;

  const handleTabKey = (event, index) => {
    const nextIndex = {
      ArrowLeft: (index + 1) % groups.length,
      ArrowDown: (index + 1) % groups.length,
      ArrowRight: (index + groups.length - 1) % groups.length,
      ArrowUp: (index + groups.length - 1) % groups.length,
      Home: 0,
      End: groups.length - 1,
    }[event.key];

    if (nextIndex === undefined) return;

    event.preventDefault();
    event.currentTarget.parentElement
      .querySelectorAll('[role="tab"]')
      [nextIndex]?.focus();
    setActiveGroupId(groups[nextIndex].id);
  };

  const handleSave = async () => {
    if (!userId || loadState !== 'ready' || saving) return;

    setSaving(true);
    setSaveFeedback(null);
    let permissionsSaved = false;
    const roleId = isAdmin ? 1 : 2;

    try {
      await updateUserPermissions({
        userId,
        role_id: roleId,
        permissions: effectivePermissions,
      });
      permissionsSaved = true;
      onRoleSaved?.(roleId);

      await updateUserWarehouses({
        user_id: userId,
        warehouse_ids: effectiveWarehouses,
      });
    } catch {
      setSaveFeedback({
        error: true,
        message: permissionsSaved
          ? 'تم حفظ الدور وصلاحيات النظام، لكن تعذّر حفظ الوصول إلى المخازن. حاول الحفظ مرة أخرى.'
          : 'تعذّر إكمال حفظ الصلاحيات. حاول مرة أخرى.',
      });
      return;
    } finally {
      setSaving(false);
    }

    const message = `تم حفظ صلاحيات ${userName}.`;
    setSaveFeedback({ error: false, message });
    onSaveSuccess?.(message);
  };

  const loadFailed = !userId || loadState === 'error';

  const selectedPermissionsCount = effectivePermissions.length;
  const selectedWarehousesCount = effectiveWarehouses.length;

  return (
    <div className="w-full space-y-4">
      {/* Header */}
      <header className="rounded-3xl border border-page-border bg-page-panel p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-page-accent-soft text-page-accent-text">
              <ShieldCheck className="size-6" />
            </span>

            <div className="min-w-0">
              <h1 className="text-xl font-extrabold text-page-primary">
                تخصيص صلاحيات المستخدمين
              </h1>
              <p className="mt-1 text-sm text-page-secondary [overflow-wrap:anywhere]">
                {userName}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className={secondaryButton}
              >
                <ArrowRight className="size-4" />
                العودة للمستخدمين
              </button>
            )}

            <button
              type="button"
              onClick={handleSave}
              disabled={!userId || loadState !== 'ready' || saving}
              className={primaryButton}
            >
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}
              {saving ? 'جارٍ الحفظ…' : 'حفظ الصلاحيات'}
            </button>
          </div>
        </div>
      </header>

      {/* Feedback */}
      {saveFeedback && (
        <div
          role={saveFeedback.error ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold ${
            saveFeedback.error
              ? 'bg-page-danger-soft text-page-danger'
              : 'bg-page-success-soft text-page-success'
          }`}
        >
          {saveFeedback.error ? (
            <AlertCircle className="size-5 shrink-0" />
          ) : (
            <Check className="size-5 shrink-0" />
          )}
          {saveFeedback.message}
        </div>
      )}

      {/* Error / Loading */}
      {loadFailed ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-page-danger-soft px-4 py-3 text-sm text-page-danger"
        >
          <span>
            {userId
              ? 'تعذّر تحميل الصلاحيات والمخازن.'
              : 'تعذّر تحديد حساب المستخدم.'}
          </span>

          {userId && (
            <button
              type="button"
              className={secondaryButton}
              onClick={() => {
                setLoadState('loading');
                setLoadAttempt((attempt) => attempt + 1);
              }}
            >
              إعادة المحاولة
            </button>
          )}
        </div>
      ) : loadState === 'loading' ? (
        <div
          role="status"
          className="flex items-center justify-center gap-3 rounded-3xl border border-page-border bg-page-panel py-16 text-sm text-page-muted"
        >
          <Loader2 className="size-5 animate-spin text-page-accent-text" />
          جارٍ تحميل الصلاحيات والمخازن…
        </div>
      ) : (
        <>
          {/* Summary cards */}
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              icon={LayoutGrid}
              label="أقسام الصلاحيات"
              value={groups.length}
              hint="الأقسام المنظمة في الصفحة"
            />
            <StatCard
              icon={CheckSquare}
              label="الصلاحيات المحددة"
              value={`${selectedPermissionsCount}/${permissions.length}`}
              hint="إجمالي صلاحيات النظام"
            />
            <StatCard
              icon={Warehouse}
              label="المخازن المسموحة"
              value={`${selectedWarehousesCount}/${warehouseOptions.length}`}
              hint="الوصول إلى المخازن"
            />
            <StatCard
              icon={ShieldCheck}
              label="وضع الحساب"
              value={isAdmin ? 'مدير' : 'مخصص'}
              hint={isAdmin ? 'صلاحيات كاملة' : 'تخصيص يدوي'}
            />
          </section>

          {/* Admin switch */}
          <label className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-page-border bg-page-panel p-4 shadow-sm sm:px-5">
            <span className="min-w-0">
              <span className="block text-sm font-extrabold text-page-primary">
                مدير النظام
              </span>
              <span className="mt-1 block text-xs leading-6 text-page-muted">
                عند التفعيل يحصل المستخدم على كامل صلاحيات النظام والوصول إلى جميع
                المخازن. عند الإيقاف يمكنك تحديد الصلاحيات يدوياً حسب الأقسام.
              </span>
            </span>

            <span className="inline-flex items-center gap-3">
              <span
                className={`rounded-xl px-3 py-1 text-xs font-bold ${
                  isAdmin
                    ? 'bg-page-success-soft text-page-success'
                    : 'bg-page-subtle text-page-secondary'
                }`}
              >
                {isAdmin ? 'مفعّل' : 'مخصص'}
              </span>

              <input
                type="checkbox"
                role="switch"
                aria-label="مدير النظام"
                checked={isAdmin}
                disabled={saving}
                onChange={(event) => {
                  edited.current = true;
                  setIsAdmin(event.target.checked);
                  setSaveFeedback(null);
                }}
                className="peer sr-only"
              />

              <span
                aria-hidden="true"
                className="relative block h-6 w-11 shrink-0 rounded-full border border-page-border bg-page-muted/40 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:border-page-accent peer-checked:bg-page-accent peer-checked:after:translate-x-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-page-accent"
              />
            </span>
          </label>

          {/* Main layout */}
          <div className="grid items-start gap-4 xl:grid-cols-[18rem_minmax(0,1fr)]">
            {/* Tabs / Groups */}
            <nav className="rounded-3xl border border-page-border bg-page-panel p-3 shadow-sm xl:sticky xl:top-4">
              <div className="mb-3 px-1">
                <h2 className="text-sm font-extrabold text-page-primary">
                  أقسام الصلاحيات
                </h2>
                <p className="mt-1 text-xs text-page-muted">
                  اختر القسم المطلوب لتخصيص الصلاحيات الخاصة به.
                </p>
              </div>

              <div
                role="tablist"
                aria-label="أقسام الصلاحيات"
                className="flex gap-2 overflow-x-auto p-1 xl:flex-col"
              >
                {groups.map((group, index) => {
                  const Icon = group.icon;
                  const active = group.id === activeGroup.id;
                  const includesWarehouses = group.id === 'warehouses';
                  const selectedCount =
                    selectedIn(group.options, effectivePermissions) +
                    (includesWarehouses
                      ? selectedIn(warehouseOptions, effectiveWarehouses)
                      : 0);

                  const total =
                    group.options.length +
                    (includesWarehouses ? warehouseOptions.length : 0);

                  return (
                    <button
                      key={group.id}
                      id={`${id}-tab-${group.id}`}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-controls={active ? `${id}-panel` : undefined}
                      tabIndex={active ? 0 : -1}
                      onClick={() => setActiveGroupId(group.id)}
                      onKeyDown={(event) => handleTabKey(event, index)}
                      className={`flex min-h-[64px] shrink-0 items-center gap-3 rounded-2xl border px-3.5 py-3 text-start transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-page-accent xl:w-full ${
                        active
                          ? 'border-page-accent/30 bg-page-accent-soft text-page-accent-text'
                          : 'border-transparent text-page-secondary hover:bg-page-hover'
                      }`}
                    >
                      <span
                        className={`grid size-10 place-items-center rounded-xl ${
                          active ? 'bg-page-panel' : 'bg-page-subtle'
                        }`}
                      >
                        <Icon className="size-5 shrink-0" />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-extrabold">
                          {group.title}
                        </span>
                        <span className="mt-1 block text-[11px] text-page-muted">
                          {selectedCount} من {total}
                        </span>
                      </span>

                      <span
                        dir="ltr"
                        className="rounded-lg bg-page-panel px-2 py-1 text-[11px] font-bold tabular-nums"
                      >
                        {selectedCount}/{total}
                      </span>
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* Main permission panel */}
            <section
              id={`${id}-panel`}
              role="tabpanel"
              aria-labelledby={`${id}-tab-${activeGroup.id}`}
              tabIndex={0}
              className="min-w-0 rounded-3xl border border-page-border bg-page-panel p-4 shadow-sm focus-visible:outline-2 focus-visible:outline-page-accent sm:p-5 lg:p-6"
            >
              <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-page-border pb-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-3">
                    <span className="grid size-11 place-items-center rounded-2xl bg-page-accent-soft text-page-accent-text">
                      <activeGroup.icon className="size-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-extrabold text-page-primary">
                        {activeGroup.title}
                      </h2>
                      <p className="mt-1 text-sm text-page-muted">
                        خصّص الصلاحيات الخاصة بهذا القسم بشكل منظم وواضح.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-page-subtle px-3 py-2 text-xs text-page-secondary">
                  {activeGroup.id === 'warehouses'
                    ? 'يشمل الوصول إلى المخازن وإجراءاتها'
                    : 'يمكنك تحديد صلاحيات هذا القسم فقط'}
                </div>
              </div>

              <div
                className={`grid gap-6 ${
                  activeGroup.id === 'warehouses' && activeGroup.options.length > 0
                    ? '2xl:grid-cols-[0.95fr_1.05fr]'
                    : ''
                }`}
              >
                {activeGroup.id === 'warehouses' && (
                  <div className="rounded-2xl border border-page-border bg-page-panel p-4">
                    <PermissionList
                      title="المخازن المسموح بالوصول إليها"
                      options={warehouseOptions}
                      selected={effectiveWarehouses}
                      disabled={isAdmin || saving}
                      onChange={(next) => {
                        edited.current = true;
                        setSelectedWarehouses(next);
                        setSaveFeedback(null);
                      }}
                      emptyMessage="لا توجد مخازن مضافة حالياً."
                    />
                  </div>
                )}

                {activeGroup.options.length > 0 && (
                  <div className="rounded-2xl border border-page-border bg-page-panel p-4">
                    <PermissionList
                      title={
                        activeGroup.id === 'warehouses'
                          ? 'إجراءات المخازن'
                          : 'الصلاحيات المتاحة'
                      }
                      options={activeGroup.options}
                      selected={effectivePermissions}
                      disabled={isAdmin || saving}
                      onChange={(next) => {
                        edited.current = true;
                        setSelectedPermissions(next);
                        setSaveFeedback(null);
                      }}
                      emptyMessage="لا توجد صلاحيات متاحة في هذا القسم."
                    />
                  </div>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}