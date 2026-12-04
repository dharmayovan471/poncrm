import { TenantLoginForm } from '@/components/auth/login-form';
import { AuthShowcase } from '@/components/auth/auth-showcase';

export default function TenantLoginPage() {
  return (
    <main className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      <AuthShowcase />

      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
        <div className="animate-fade-up flex w-full max-w-sm flex-col gap-6">
          <div className="flex justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/skythings-logo-full.png" alt="SkyThings Tech AI" width={240} height={57} className="h-auto w-60" />
          </div>
          <div className="flex flex-col items-center gap-1 text-center">
            <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">Sign in to your workspace</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Enter your business code, email, and password</p>
          </div>
          <TenantLoginForm />
        </div>
      </div>
    </main>
  );
}
