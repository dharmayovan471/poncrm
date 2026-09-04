import { SuperAdminLoginForm } from '@/components/auth/login-form';
import { AuthShowcase, PLATFORM_SLIDES } from '@/components/auth/auth-showcase';

export default function SuperAdminLoginPage() {
  return (
    <main className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      <AuthShowcase slides={PLATFORM_SLIDES} />

      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
        <div className="animate-fade-up flex w-full max-w-sm flex-col gap-6">
          <div className="flex flex-col items-center gap-1 text-center lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-theme bg-primary text-lg font-semibold text-primary-foreground">
              P
            </span>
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
