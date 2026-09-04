import { TenantCreateForm } from '@/components/admin/tenant-form';

export default function NewTenantPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">New tenant</h1>
      <TenantCreateForm />
    </div>
  );
}
