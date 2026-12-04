'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PasswordInput } from './password-input';
import { apiFetch } from '@/lib/api-client';

interface FieldErrors {
  [key: string]: string[] | undefined;
}

export function SuperAdminLoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    setFieldErrors({});

    const result = await apiFetch('/api/auth/super-admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });

    setSubmitting(false);

    if (!result.success) {
      setFieldErrors(result.error.fieldErrors ?? {});
      setFormError(result.error.fieldErrors ? null : result.error.message);
      return;
    }

    router.push('/admin/dashboard');
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor="email" className="text-sm font-medium text-slate-700">
          Email
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
        />
        {fieldErrors.email ? <p className="text-xs text-red-600">{fieldErrors.email[0]}</p> : null}
      </div>

      <PasswordInput label="Password" value={password} onChange={setPassword} error={fieldErrors.password?.[0]} />

      <div className="flex justify-end text-sm">
        <a href="/forgot-password" className="font-medium text-indigo-600 hover:underline">
          Forgot password?
        </a>
      </div>

      {formError ? <p className="text-sm text-red-600">{formError}</p> : null}

      <button
        type="submit"
        disabled={submitting}
        className="group relative overflow-hidden rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-indigo-600/30 active:translate-y-0 disabled:translate-y-0 disabled:opacity-50 disabled:shadow-none"
      >
        {/* Sheen sweeps across once on hover. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full"
        />
        <span className="relative">{submitting ? 'Signing in…' : 'Sign in'}</span>
      </button>
    </form>
  );
}

export function TenantLoginForm() {
  const [tenantCode, setTenantCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    setFieldErrors({});

    const result = await apiFetch('/api/auth/tenant/login', {
      method: 'POST',
      body: JSON.stringify({ tenantCode, email, password }),
    });

    setSubmitting(false);

    if (!result.success) {
      setFieldErrors(result.error.fieldErrors ?? {});
      setFormError(result.error.fieldErrors ? null : result.error.message);
      return;
    }

    // In production the shell and this app are served from one origin (IIS
    // proxies the Next-owned paths to Node), so a relative target is correct
    // and needs no build-time configuration. Only local development, where the
    // shell runs on its own port, needs an absolute URL. This mirrors the
    // shell's own login-redirect.ts, which switches on the same condition.
    const shellUrl =
      process.env.NEXT_PUBLIC_SHELL_APP_URL ??
      (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:4200');
    window.location.href = `${shellUrl}/home`;
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor="tenantCode" className="text-sm font-medium text-slate-700">
          Business code
        </label>
        <input
          id="tenantCode"
          value={tenantCode}
          onChange={(e) => setTenantCode(e.target.value)}
          placeholder="e.g. TCP-482913"
          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
        />
        {fieldErrors.tenantCode ? <p className="text-xs text-red-600">{fieldErrors.tenantCode[0]}</p> : null}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="email" className="text-sm font-medium text-slate-700">
          Email
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
        />
        {fieldErrors.email ? <p className="text-xs text-red-600">{fieldErrors.email[0]}</p> : null}
      </div>

      <PasswordInput label="Password" value={password} onChange={setPassword} error={fieldErrors.password?.[0]} />

      <div className="flex justify-end text-sm">
        <a href="/forgot-password" className="font-medium text-indigo-600 hover:underline">
          Forgot password?
        </a>
      </div>

      {formError ? <p className="text-sm text-red-600">{formError}</p> : null}

      <button
        type="submit"
        disabled={submitting}
        className="group relative overflow-hidden rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-indigo-600/30 active:translate-y-0 disabled:translate-y-0 disabled:opacity-50 disabled:shadow-none"
      >
        {/* Sheen sweeps across once on hover. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full"
        />
        <span className="relative">{submitting ? 'Signing in…' : 'Sign in'}</span>
      </button>
    </form>
  );
}
