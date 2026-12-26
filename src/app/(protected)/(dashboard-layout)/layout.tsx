import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { BetaAlert } from '@/components/beta-alert';
import { getUser } from '@/auth/server';
import { DashboardSidebar } from './_components/dashboard-sidebar';

interface DashboardLayoutProps {
  children: ReactNode;
}

export default async function DashboardLayout({
  children
}: DashboardLayoutProps) {
  const user = await getUser();

  if (!user) {
    redirect('/login');
  }

  return (
    <div className="flex h-full min-h-screen">
      <DashboardSidebar />

      <main className="flex flex-1 flex-col items-center gap-10 p-8">
        <BetaAlert />
        {children}
      </main>
    </div>
  );
}
