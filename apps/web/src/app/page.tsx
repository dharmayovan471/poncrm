import Link from 'next/link';

export default function LandingPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-50 px-6 text-center dark:bg-slate-950">
      <h1 className="text-3xl font-semibold text-slate-900 dark:text-slate-100">pon — CRM/ERP Platform</h1>
      <p className="max-w-md text-slate-600 dark:text-slate-400">
        A multi-tenant business management platform. Sign in to your workspace or manage tenants as a platform
        administrator.
      </p>
      <div className="flex gap-3">
        <Link href="/login" className="rounded-theme bg-accent px-4 py-2 text-sm font-medium text-accent-foreground hover:opacity-90">
          Tenant sign in
        </Link>
        <Link
          href="/admin/login"
          className="rounded-theme border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Super Admin sign in
        </Link>
      </div>
    </main>
  );
}
