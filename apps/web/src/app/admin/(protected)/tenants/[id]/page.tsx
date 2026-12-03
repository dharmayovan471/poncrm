'use client';

import { useEffect, useState, use as usePromise } from 'react';
import { TENANT_MODULES, TENANT_MODULE_LABELS } from '@pon/shared';
import { apiFetch } from '@/lib/api-client';
import { StatusBadge } from '@/components/admin/status-badge';
import { PasswordInput } from '@/components/auth/password-input';

interface Tenant {
  id: string;
  tenantCode: string;
  companyName: string;
  legalName: string | null;
  email: string;
  mobile: string | null;
  addressLine1: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  taxGstNumber: string | null;
  currency: string;
  timezone: string;
  status: string;
  maxUsers: number;
  enabledModules: string[];
  subscriptionPlanId: string | null;
  subscriptionStartDate: string | null;
  subscriptionExpiryDate: string | null;
}

interface SubscriptionPlan {
  id: string;
  name: string;
}

const ALL_MODULES = TENANT_MODULES;

const inputClass =
  'w-full rounded-theme border border-slate-300 px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent dark:border-slate-700';

export default function TenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = usePromise(params);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editForm, setEditForm] = useState<Partial<Tenant>>({});
  const [planForm, setPlanForm] = useState({ subscriptionPlanId: '', subscriptionStartDate: '', subscriptionExpiryDate: '' });
  const [maxUsers, setMaxUsers] = useState(10);
  const [selectedModules, setSelectedModules] = useState<string[]>([]);
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [adminPasswordError, setAdminPasswordError] = useState<string | null>(null);

  async function loadTenant() {
    const res = await apiFetch<Tenant>(`/api/admin/tenants/${id}`);
    if (res.success) {
      setTenant(res.data);
      setEditForm(res.data);
      setPlanForm({
        subscriptionPlanId: res.data.subscriptionPlanId ?? '',
        subscriptionStartDate: res.data.subscriptionStartDate ?? '',
        subscriptionExpiryDate: res.data.subscriptionExpiryDate ?? '',
      });
      setMaxUsers(res.data.maxUsers);
      setSelectedModules(res.data.enabledModules);
      setError(null);
    } else {
      setError(res.error.message);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadTenant();
    apiFetch<SubscriptionPlan[]>('/api/admin/subscription-plans').then((res) => {
      if (res.success) setPlans(res.data);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function runAction(action: () => Promise<void>, successMessage: string) {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      setNotice(successMessage);
      await loadTenant();
    } finally {
      setBusy(false);
    }
  }

  async function handleSetAdminPassword() {
    setBusy(true);
    setNotice(null);
    setAdminPasswordError(null);
    try {
      const res = await apiFetch<{ message: string }>(`/api/admin/tenants/${id}/admin-password`, {
        method: 'PATCH',
        body: JSON.stringify({ password: newAdminPassword }),
      });
      if (!res.success) {
        setAdminPasswordError(res.error.fieldErrors?.password?.[0] ?? res.error.message);
        return;
      }
      setNotice(res.data.message);
      setNewAdminPassword('');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="animate-pulse text-sm text-slate-500 dark:text-slate-400">Loading tenant…</div>;
  if (error || !tenant) return <p className="text-sm text-red-600">{error ?? 'Tenant not found'}</p>;

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">{tenant.companyName}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {tenant.tenantCode} · <StatusBadge status={tenant.status} />
          </p>
        </div>
        <div className="flex gap-2">
          {tenant.status !== 'ACTIVE' ? (
            <ActionButton
              disabled={busy}
              onClick={() => runAction(async () => {
                const res = await apiFetch(`/api/admin/tenants/${id}/activate`, { method: 'POST' });
                if (!res.success) throw new Error(res.error.message);
              }, 'Tenant activated')}
            >
              Activate
            </ActionButton>
          ) : null}
          {tenant.status !== 'SUSPENDED' ? (
            <ActionButton
              disabled={busy}
              onClick={() => runAction(async () => {
                const res = await apiFetch(`/api/admin/tenants/${id}/suspend`, { method: 'POST' });
                if (!res.success) throw new Error(res.error.message);
              }, 'Tenant suspended')}
            >
              Suspend
            </ActionButton>
          ) : null}
          {tenant.status !== 'ARCHIVED' ? (
            <ActionButton
              disabled={busy}
              danger
              onClick={() => runAction(async () => {
                const res = await apiFetch(`/api/admin/tenants/${id}/archive`, { method: 'POST' });
                if (!res.success) throw new Error(res.error.message);
              }, 'Tenant archived')}
            >
              Archive
            </ActionButton>
          ) : null}
        </div>
      </div>

      {notice ? <p className="text-sm text-green-700 dark:text-green-400">{notice}</p> : null}

      <section className="theme-card rounded-theme bg-white p-5 dark:bg-slate-900">
        <h2 className="mb-4 text-sm font-medium text-slate-900 dark:text-slate-100">Tenant details</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <LabeledInput label="Company name" value={editForm.companyName ?? ''} onChange={(v) => setEditForm((f) => ({ ...f, companyName: v }))} />
          <LabeledInput label="Legal name" value={editForm.legalName ?? ''} onChange={(v) => setEditForm((f) => ({ ...f, legalName: v }))} />
          <LabeledInput label="Email" value={editForm.email ?? ''} onChange={(v) => setEditForm((f) => ({ ...f, email: v }))} />
          <LabeledInput label="Mobile" value={editForm.mobile ?? ''} onChange={(v) => setEditForm((f) => ({ ...f, mobile: v }))} />
          <LabeledInput label="Address" value={editForm.addressLine1 ?? ''} onChange={(v) => setEditForm((f) => ({ ...f, addressLine1: v }))} />
          <LabeledInput label="Country" value={editForm.country ?? ''} onChange={(v) => setEditForm((f) => ({ ...f, country: v }))} />
          <LabeledInput label="State" value={editForm.state ?? ''} onChange={(v) => setEditForm((f) => ({ ...f, state: v }))} />
          <LabeledInput label="City" value={editForm.city ?? ''} onChange={(v) => setEditForm((f) => ({ ...f, city: v }))} />
          <LabeledInput label="Tax / GST number" value={editForm.taxGstNumber ?? ''} onChange={(v) => setEditForm((f) => ({ ...f, taxGstNumber: v }))} />
        </div>
        <div className="mt-4">
          <ActionButton
            disabled={busy}
            onClick={() =>
              runAction(async () => {
                const res = await apiFetch(`/api/admin/tenants/${id}`, { method: 'PATCH', body: JSON.stringify(editForm) });
                if (!res.success) throw new Error(res.error.message);
              }, 'Tenant details saved')
            }
          >
            Save details
          </ActionButton>
        </div>
      </section>

      <section className="theme-card rounded-theme bg-white p-5 dark:bg-slate-900">
        <h2 className="mb-4 text-sm font-medium text-slate-900 dark:text-slate-100">Subscription plan</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-slate-700 dark:text-slate-300">Plan</label>
            <select className={inputClass} value={planForm.subscriptionPlanId} onChange={(e) => setPlanForm((f) => ({ ...f, subscriptionPlanId: e.target.value }))}>
              <option value="">Select…</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <LabeledInput type="date" label="Start date" value={planForm.subscriptionStartDate ?? ''} onChange={(v) => setPlanForm((f) => ({ ...f, subscriptionStartDate: v }))} />
          <LabeledInput type="date" label="Expiry date" value={planForm.subscriptionExpiryDate ?? ''} onChange={(v) => setPlanForm((f) => ({ ...f, subscriptionExpiryDate: v }))} />
        </div>
        <div className="mt-4">
          <ActionButton
            disabled={busy}
            onClick={() =>
              runAction(async () => {
                const res = await apiFetch(`/api/admin/tenants/${id}/plan`, { method: 'PATCH', body: JSON.stringify(planForm) });
                if (!res.success) throw new Error(res.error.message);
              }, 'Subscription plan updated')
            }
          >
            Update plan
          </ActionButton>
        </div>
      </section>

      <section className="theme-card rounded-theme bg-white p-5 dark:bg-slate-900">
        <h2 className="mb-1 text-sm font-medium text-slate-900 dark:text-slate-100">Modules</h2>
        <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
          Only the ticked modules appear in this tenant&apos;s menu. Unticked modules are hidden and their screens are blocked.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {ALL_MODULES.map((m) => (
            <label key={m} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                className="accent-accent"
                checked={selectedModules.includes(m)}
                onChange={(e) =>
                  setSelectedModules((mods) => (e.target.checked ? [...mods, m] : mods.filter((x) => x !== m)))
                }
              />
              {TENANT_MODULE_LABELS[m]}
            </label>
          ))}
        </div>
        <div className="mt-4">
          <ActionButton
            disabled={busy}
            onClick={() =>
              runAction(async () => {
                const res = await apiFetch(`/api/admin/tenants/${id}/modules`, { method: 'PATCH', body: JSON.stringify({ enabledModules: selectedModules.filter((m) => (TENANT_MODULES as readonly string[]).includes(m)) }) });
                if (!res.success) throw new Error(res.error.message);
              }, 'Modules updated')
            }
          >
            Save modules
          </ActionButton>
        </div>
      </section>

      <section className="theme-card rounded-theme bg-white p-5 dark:bg-slate-900">
        <h2 className="mb-4 text-sm font-medium text-slate-900 dark:text-slate-100">Limits</h2>
        <div className="max-w-xs">
          <LabeledInput type="number" label="Max users" value={String(maxUsers)} onChange={(v) => setMaxUsers(Number(v))} />
        </div>
        <div className="mt-4">
          <ActionButton
            disabled={busy}
            onClick={() =>
              runAction(async () => {
                const res = await apiFetch(`/api/admin/tenants/${id}/limits`, { method: 'PATCH', body: JSON.stringify({ maxUsers }) });
                if (!res.success) throw new Error(res.error.message);
              }, 'Limits updated')
            }
          >
            Save limits
          </ActionButton>
        </div>
      </section>

      <section className="theme-card rounded-theme bg-white p-5 dark:bg-slate-900">
        <h2 className="mb-2 text-sm font-medium text-slate-900 dark:text-slate-100">Tenant admin</h2>

        <div className="flex flex-col gap-3 border-b border-slate-100 pb-5 dark:border-slate-800">
          <p className="text-sm text-slate-500 dark:text-slate-400">Set this tenant&apos;s admin password directly. Their existing sessions will be signed out.</p>
          <div className="max-w-xs">
            <PasswordInput
              label="New password"
              value={newAdminPassword}
              onChange={setNewAdminPassword}
              error={adminPasswordError ?? undefined}
              autoComplete="new-password"
            />
          </div>
          <div>
            <ActionButton disabled={busy || !newAdminPassword} onClick={handleSetAdminPassword}>
              Set password
            </ActionButton>
          </div>
        </div>

        <div className="flex flex-col gap-3 pt-5">
          <p className="text-sm text-slate-500 dark:text-slate-400">Or send a password reset email to this tenant&apos;s admin user instead.</p>
          <div>
            <ActionButton
              disabled={busy}
              danger
              onClick={() =>
                runAction(async () => {
                  const res = await apiFetch(`/api/admin/tenants/${id}/reset-admin-password`, { method: 'POST' });
                  if (!res.success) throw new Error(res.error.message);
                }, 'Password reset email sent')
              }
            >
              Email reset link
            </ActionButton>
          </div>
        </div>
      </section>
    </div>
  );
}

function LabeledInput({ label, value, onChange, type = 'text' }: { label: string; value: string; onChange: (v: string) => void; type?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</label>
      <input type={type} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  disabled,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`rounded-theme px-3 py-2 text-sm font-medium disabled:opacity-50 ${
        danger
          ? 'border border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950/40'
          : 'bg-accent text-accent-foreground hover:opacity-90'
      }`}
    >
      {children}
    </button>
  );
}
