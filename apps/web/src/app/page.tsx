import Link from 'next/link';

const COMPANY_URL = 'https://saarccases.com/';

export default function LandingPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-50 px-6 text-center dark:bg-slate-950">
      <a href={COMPANY_URL} target="_blank" rel="noreferrer" className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/skythinks-ai-mark.png" alt="" width={44} height={44} className="h-11 w-11" />
        <span className="text-3xl font-semibold text-slate-900 dark:text-slate-100">
          Sky<span className="font-normal opacity-90">Thinks</span>
        </span>
      </a>

      <p className="max-w-md text-slate-600 dark:text-slate-400">
        A multi-tenant CRM &amp; ERP platform. Sign in to your workspace or manage tenants as a platform administrator.
      </p>

      <div className="flex gap-3">
        <Link href="/login" className="rounded-theme bg-accent px-4 py-2 text-sm font-medium text-accent-foreground hover:opacity-90">
          Business sign in
        </Link>
        <Link
          href="/admin/login"
          className="rounded-theme border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Super Admin sign in
        </Link>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-500">
        ©&nbsp;{new Date().getFullYear()}{' '}
        <a href={COMPANY_URL} target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-slate-700 hover:underline dark:hover:text-slate-300">
          SkyThinks
        </a>
        . CRM &amp; ERP platform.
      </p>
    </main>
  );
}
