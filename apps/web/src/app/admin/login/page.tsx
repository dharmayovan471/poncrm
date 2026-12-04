import { SuperAdminLoginForm } from '@/components/auth/login-form';
import { AuthShowcase, PLATFORM_SLIDES } from '@/components/auth/auth-showcase';
import { AuthFormPanel } from '@/components/auth/auth-form-panel';

export default function SuperAdminLoginPage() {
  return (
    <main className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      <AuthShowcase slides={PLATFORM_SLIDES} />
      <AuthFormPanel title="Super Admin sign in" subtitle="Platform administration access.">
        <SuperAdminLoginForm />
      </AuthFormPanel>
    </main>
  );
}
