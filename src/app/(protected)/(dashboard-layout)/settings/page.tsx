import { User } from 'lucide-react';
import { getUser } from '@/auth/server';
import { DashboardPageHeader } from '../_components/dashboard-page-header';
import { SettingsProfileForm } from './_components/settings-profile-form';

export default async function ProfileSettingsPage() {
  const user = await getUser();

  return (
    <section className="flex w-full flex-col gap-12">
      <DashboardPageHeader
        title="Perfil"
        subtitle="Atualize suas informações pessoais do perfil."
        icon={<User size={24} />}
      />

      <SettingsProfileForm user={user} />
    </section>
  );
}
