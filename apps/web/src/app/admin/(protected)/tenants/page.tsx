'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api-client';
import { TenantTable, type TenantRow } from '@/components/admin/tenant-table';
import type { Paginated } from '@pon/shared';

const STATUS_OPTIONS = ['', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'];

export default function TenantsListPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Paginated<TenantRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (search) params.set('search', search);
    if (status) params.set('status', status);

    apiFetch<Paginated<TenantRow>>(`/api/admin/tenants?${params.toString()}`).then((res) => {
      setLoading(false);
      if (res.success) {
        setResult(res.data);
        setError(null);
      } else {
        setError(res.error.message);
      }
    });
  }, [search, status, page]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Tenants</h1>
        <Link href="/admin/tenants/new" className="rounded-theme bg-accent px-4 py-2 text-sm font-medium text-accent-foreground hover:opacity-90">
          New tenant
        </Link>
      </div>

      <div className="flex gap-3">
        <input
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
          placeholder="Search by company, code, or email…"
          className="w-full max-w-sm rounded-theme border border-slate-300 px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent dark:border-slate-700"
        />
        <select
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
          className="rounded-theme border border-slate-300 px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent dark:border-slate-700"
        >
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s || 'All statuses'}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="animate-pulse text-sm text-slate-500 dark:text-slate-400">Loading tenants…</div>
      ) : error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : (
        <>
          <TenantTable tenants={result?.items ?? []} />
          {result && result.totalPages > 1 ? (
            <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-400">
              <span>
                Page {result.page} of {result.totalPages} ({result.total} tenants)
              </span>
              <div className="flex gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="rounded-theme border border-slate-300 px-3 py-1 disabled:opacity-40 dark:border-slate-700"
                >
                  Previous
                </button>
                <button
                  disabled={page >= result.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-theme border border-slate-300 px-3 py-1 disabled:opacity-40 dark:border-slate-700"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
