'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { ThemeCustomizer } from '@/components/theme/theme-customizer';

const NAV_ITEMS = [
  { href: '/admin/dashboard', label: 'Dashboard' },
  { href: '/admin/tenants', label: 'Tenants' },
];

export default function ProtectedAdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [admin, setAdmin] = useState<{ fullName: string; email: string } | null>(null);

  useEffect(() => {
    apiFetch<{ actorType: string; fullName: string; email: string }>('/api/auth/me').then((result) => {
      if (result.success && result.data.actorType === 'SUPER_ADMIN') {
        setAdmin(result.data);
      } else {
        router.push('/admin/login');
      }
    });
  }, [router]);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    router.push('/admin/login');
  }

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      <aside className="flex w-56 flex-col bg-primary text-primary-foreground">
        <div className="border-b border-white/10 px-4 py-4 text-sm font-semibold">Super Admin</div>
        <nav className="flex flex-1 flex-col gap-1 p-3">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`rounded-theme px-3 py-2 text-sm font-medium ${
                pathname.startsWith(item.href) ? 'bg-accent text-accent-foreground' : 'text-white/80 hover:bg-white/10'
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-white/10 p-3">
          <p className="truncate text-xs text-white/70">{admin?.email}</p>
          <button onClick={handleLogout} className="mt-2 text-xs font-medium text-white/80 hover:text-accent hover:underline">
            Log out
          </button>
        </div>
      </aside>
      <div className="flex flex-1 flex-col">
        <header className="flex items-center justify-end border-b border-slate-200 bg-white px-6 py-3 dark:border-slate-800 dark:bg-slate-900">
          <ThemeCustomizer />
        </header>
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
