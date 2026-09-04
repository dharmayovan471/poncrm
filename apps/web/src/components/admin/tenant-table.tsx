import Link from 'next/link';
import { StatusBadge } from './status-badge';

export interface TenantRow {
  id: string;
  tenantCode: string;
  companyName: string;
  email: string;
  status: string;
  createdAt: string;
}

export function TenantTable({ tenants }: { tenants: TenantRow[] }) {
  if (tenants.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-theme border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-900">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No tenants found</p>
        <p className="text-sm text-slate-500 dark:text-slate-400">Try adjusting your search or filters, or create a new tenant.</p>
      </div>
    );
  }

  return (
    <div className="theme-card overflow-hidden rounded-theme bg-white dark:bg-slate-900">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          <tr>
            <th className="px-4 py-2 font-medium">Company</th>
            <th className="px-4 py-2 font-medium">Tenant code</th>
            <th className="px-4 py-2 font-medium">Email</th>
            <th className="px-4 py-2 font-medium">Status</th>
            <th className="px-4 py-2 font-medium">Created</th>
          </tr>
        </thead>
        <tbody>
          {tenants.map((t) => (
            <tr key={t.id} className="border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50">
              <td className="px-4 py-2">
                <Link href={`/admin/tenants/${t.id}`} className="font-medium text-accent hover:underline">
                  {t.companyName}
                </Link>
              </td>
              <td className="px-4 py-2 text-slate-500 dark:text-slate-400">{t.tenantCode}</td>
              <td className="px-4 py-2 text-slate-500 dark:text-slate-400">{t.email}</td>
              <td className="px-4 py-2">
                <StatusBadge status={t.status} />
              </td>
              <td className="px-4 py-2 text-slate-500 dark:text-slate-400">{new Date(t.createdAt).toLocaleDateString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
