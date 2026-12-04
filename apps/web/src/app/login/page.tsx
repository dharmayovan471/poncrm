import { TenantLoginForm } from '@/components/auth/login-form';
import { AuthShowcase } from '@/components/auth/auth-showcase';
import { AuthFormPanel } from '@/components/auth/auth-form-panel';

export default function TenantLoginPage() {
  return (
    <main className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      <AuthShowcase />
      <AuthFormPanel title="Welcome back" subtitle="Sign in with your business code, email and password.">
        <TenantLoginForm />
      </AuthFormPanel>
    </main>
  );
}
