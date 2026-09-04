'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { StatusBadge } from '@/components/admin/status-badge';

interface Summary {
  totalTenants: number;
  activeTenants: number;
  suspendedTenants: number;
  trialTenants: number;
  activeUsers: number;
  subscriptionRevenueMonthly: number;
}

interface TenantRow {
  id: string;
  tenantCode: string;
  companyName: string;
  status: string;
  createdAt: string;
}

interface LoginActivityRow {
  id: string;
  emailAttempted: string;
  success: boolean;
  failureReason: string | null;
  ipAddress: string | null;
  createdAt: string;
}

interface Alert {
  type: string;
  tenantId: string;
  message: string;
}

const STAT_CARDS: Array<{ key: keyof Summary; label: string; format?: (v: number) => string }> = [
  { key: 'totalTenants', label: 'Total tenants' },
  { key: 'activeTenants', label: 'Active tenants' },
  { key: 'suspendedTenants', label: 'Suspended tenants' },
  { key: 'trialTenants', label: 'Trial tenants' },
  { key: 'activeUsers', label: 'Active users' },
  { key: 'subscriptionRevenueMonthly', label: 'Monthly revenue', format: (v) => `₹${v.toLocaleString()}` },
];

export default function AdminDashboardPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [recentTenants, setRecentTenants] = useState<TenantRow[]>([]);
  const [recentLogins, setRecentLogins] = useState<LoginActivityRow[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const [summaryRes, tenantsRes, loginsRes, alertsRes] = await Promise.all([
        apiFetch<Summary>('/api/admin/dashboard/summary'),
        apiFetch<TenantRow[]>('/api/admin/dashboard/recent-tenants'),
        apiFetch<LoginActivityRow[]>('/api/admin/dashboard/recent-logins'),
        apiFetch<Alert[]>('/api/admin/dashboard/alerts'),
      ]);

      if (!summaryRes.success) {
        setError(summaryRes.error.message);
        setLoading(false);
        return;
      }

      setSummary(summaryRes.data);
      if (tenantsRes.success) setRecentTenants(tenantsRes.data);
      if (loginsRes.success) setRecentLogins(loginsRes.data);
      if (alertsRes.success) setAlerts(alertsRes.data);
      setLoading(false);
    }
    load();
  }, []);

  if (loading) {
    return <div className="animate-pulse text-sm text-slate-500 dark:text-slate-400">Loading dashboard…</div>;
  }

  if (error) {
    return <p className="text-sm text-red-600">{error}</p>;
  }

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Dashboard</h1>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {STAT_CARDS.map((card) => (
          <div key={card.key} className="theme-card rounded-theme bg-white p-4 dark:bg-slate-900">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{card.label}</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">
              {summary ? (card.format ? card.format(summary[card.key]) : summary[card.key]) : '—'}
            </p>
          </div>
        ))}
      </div>

      {alerts.length > 0 ? (
        <div className="rounded-theme border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/50 dark:bg-amber-950/40">
          <p className="text-sm font-medium text-amber-900 dark:text-amber-300">System alerts</p>
          <ul className="mt-2 flex flex-col gap-1 text-sm text-amber-800 dark:text-amber-400">
            {alerts.map((a, i) => (
              <li key={i}>{a.message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="theme-card rounded-theme bg-white dark:bg-slate-900">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900 dark:border-slate-800 dark:text-slate-100">
            Recent tenant registrations
          </div>
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2 font-medium">Company</th>
                <th className="px-4 py-2 font-medium">Code</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {recentTenants.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-slate-400 dark:text-slate-600">
                    No tenants yet
                  </td>
                </tr>
              ) : (
                recentTenants.map((t) => (
                  <tr key={t.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-4 py-2">{t.companyName}</td>
                    <td className="px-4 py-2 text-slate-500 dark:text-slate-400">{t.tenantCode}</td>
                    <td className="px-4 py-2">
                      <StatusBadge status={t.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="theme-card rounded-theme bg-white dark:bg-slate-900">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900 dark:border-slate-800 dark:text-slate-100">
            Recent login activity
          </div>
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2 font-medium">Email</th>
                <th className="px-4 py-2 font-medium">Result</th>
                <th className="px-4 py-2 font-medium">IP</th>
              </tr>
            </thead>
            <tbody>
              {recentLogins.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-slate-400 dark:text-slate-600">
                    No login activity yet
                  </td>
                </tr>
              ) : (
                recentLogins.map((l) => (
                  <tr key={l.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-4 py-2">{l.emailAttempted}</td>
                    <td className="px-4 py-2">
                      {l.success ? (
                        <span className="text-green-700 dark:text-green-400">Success</span>
                      ) : (
                        <span className="text-red-600">{l.failureReason ?? 'Failed'}</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-slate-500 dark:text-slate-400">{l.ipAddress}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
