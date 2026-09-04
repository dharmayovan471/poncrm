'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api-client';

interface SubscriptionPlan {
  id: string;
  name: string;
  code: string;
}

interface FieldErrors {
  [key: string]: string[] | undefined;
}

const initialForm = {
  companyName: '',
  legalName: '',
  email: '',
  mobile: '',
  addressLine1: '',
  country: '',
  state: '',
  city: '',
  taxGstNumber: '',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  subscriptionPlanId: '',
  subscriptionStartDate: new Date().toISOString().slice(0, 10),
  subscriptionExpiryDate: '',
  maxUsers: 10,
  adminEmail: '',
  adminFirstName: '',
  adminLastName: '',
};

export function TenantCreateForm() {
  const router = useRouter();
  const [form, setForm] = useState(initialForm);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  useEffect(() => {
    apiFetch<SubscriptionPlan[]>('/api/admin/subscription-plans').then((res) => {
      if (res.success) setPlans(res.data);
    });
  }, []);

  function update<K extends keyof typeof initialForm>(key: K, value: (typeof initialForm)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    setFieldErrors({});

    const result = await apiFetch<{ id: string }>('/api/admin/tenants', {
      method: 'POST',
      body: JSON.stringify({ ...form, maxUsers: Number(form.maxUsers) }),
    });

    setSubmitting(false);
    if (!result.success) {
      setFieldErrors(result.error.fieldErrors ?? {});
      setFormError(result.error.fieldErrors ? null : result.error.message);
      return;
    }

    router.push(`/admin/tenants/${result.data.id}`);
  }

  const inputClass =
    'w-full rounded-theme border border-slate-300 px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent dark:border-slate-700';

  return (
    <form onSubmit={handleSubmit} className="flex max-w-2xl flex-col gap-6">
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Company name" error={fieldErrors.companyName?.[0]}>
          <input className={inputClass} value={form.companyName} onChange={(e) => update('companyName', e.target.value)} />
        </Field>
        <Field label="Legal name" error={fieldErrors.legalName?.[0]}>
          <input className={inputClass} value={form.legalName} onChange={(e) => update('legalName', e.target.value)} />
        </Field>
        <Field label="Email" error={fieldErrors.email?.[0]}>
          <input type="email" className={inputClass} value={form.email} onChange={(e) => update('email', e.target.value)} />
        </Field>
        <Field label="Mobile" error={fieldErrors.mobile?.[0]}>
          <input className={inputClass} value={form.mobile} onChange={(e) => update('mobile', e.target.value)} />
        </Field>
        <Field label="Address" error={fieldErrors.addressLine1?.[0]}>
          <input className={inputClass} value={form.addressLine1} onChange={(e) => update('addressLine1', e.target.value)} />
        </Field>
        <Field label="Country" error={fieldErrors.country?.[0]}>
          <input className={inputClass} value={form.country} onChange={(e) => update('country', e.target.value)} />
        </Field>
        <Field label="State" error={fieldErrors.state?.[0]}>
          <input className={inputClass} value={form.state} onChange={(e) => update('state', e.target.value)} />
        </Field>
        <Field label="City" error={fieldErrors.city?.[0]}>
          <input className={inputClass} value={form.city} onChange={(e) => update('city', e.target.value)} />
        </Field>
        <Field label="Tax / GST number" error={fieldErrors.taxGstNumber?.[0]}>
          <input className={inputClass} value={form.taxGstNumber} onChange={(e) => update('taxGstNumber', e.target.value)} />
        </Field>
        <Field label="Currency" error={fieldErrors.currency?.[0]}>
          <input className={inputClass} value={form.currency} onChange={(e) => update('currency', e.target.value)} />
        </Field>
        <Field label="Timezone" error={fieldErrors.timezone?.[0]}>
          <input className={inputClass} value={form.timezone} onChange={(e) => update('timezone', e.target.value)} />
        </Field>
        <Field label="Max users" error={fieldErrors.maxUsers?.[0]}>
          <input type="number" min={1} className={inputClass} value={form.maxUsers} onChange={(e) => update('maxUsers', Number(e.target.value))} />
        </Field>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Subscription plan" error={fieldErrors.subscriptionPlanId?.[0]}>
          <select className={inputClass} value={form.subscriptionPlanId} onChange={(e) => update('subscriptionPlanId', e.target.value)}>
            <option value="">Select a plan…</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <div />
        <Field label="Subscription start date" error={fieldErrors.subscriptionStartDate?.[0]}>
          <input type="date" className={inputClass} value={form.subscriptionStartDate} onChange={(e) => update('subscriptionStartDate', e.target.value)} />
        </Field>
        <Field label="Subscription expiry date" error={fieldErrors.subscriptionExpiryDate?.[0]}>
          <input type="date" className={inputClass} value={form.subscriptionExpiryDate} onChange={(e) => update('subscriptionExpiryDate', e.target.value)} />
        </Field>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <h2 className="col-span-full text-sm font-medium text-slate-900 dark:text-slate-100">Tenant admin account</h2>
        <Field label="Admin first name" error={fieldErrors.adminFirstName?.[0]}>
          <input className={inputClass} value={form.adminFirstName} onChange={(e) => update('adminFirstName', e.target.value)} />
        </Field>
        <Field label="Admin last name" error={fieldErrors.adminLastName?.[0]}>
          <input className={inputClass} value={form.adminLastName} onChange={(e) => update('adminLastName', e.target.value)} />
        </Field>
        <Field label="Admin email" error={fieldErrors.adminEmail?.[0]}>
          <input type="email" className={inputClass} value={form.adminEmail} onChange={(e) => update('adminEmail', e.target.value)} />
        </Field>
      </section>

      {formError ? <p className="text-sm text-red-600">{formError}</p> : null}

      <div>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-theme bg-accent px-4 py-2 text-sm font-medium text-accent-foreground hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? 'Creating…' : 'Create tenant'}
        </button>
      </div>
    </form>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</label>
      {children}
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
