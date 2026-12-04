import { SuperAdminLoginForm } from '@/components/auth/login-form';
import { AuthShowcase, PLATFORM_SLIDES } from '@/components/auth/auth-showcase';

export default function SuperAdminLoginPage() {
  return (
    <main className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      <AuthShowcase slides={PLATFORM_SLIDES} />

      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
        <div className="animate-fade-up flex w-full max-w-sm flex-col gap-6">
          <div className="flex justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/skythings-logo-full.png" alt="SkyThings Tech AI" width={240} height={57} className="h-auto w-60" />
          </div>
          <div className="flex flex-col items-center gap-1 text-center">
            <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">Super Admin sign in</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Platform administration access</p>
          </div>
          <SuperAdminLoginForm />
        </div>
      </div>
    </main>
  );
}
