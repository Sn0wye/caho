import { Home, Plus, Search } from 'lucide-react';
import { Separator } from '@/components/ui/separator';
import { getUser } from '@/auth/server';
import { DashboardPageHeader } from '../_components/dashboard-page-header';
import { DashboardBanner } from './_components/dashboard-banner';
import { DashboardOptionCard } from './_components/dashboard-option-card';
import { DashboardPrivateRoomModal } from './_components/dashboard-private-room-modal';

export default async function DashboardPage() {
  // Renders alongside the layout that redirects, so the user may be null here.
  const name = (await getUser())?.username;

  return (
    <section className="flex w-full max-w-6xl flex-col gap-8">
      <DashboardPageHeader
        title="Dashboard"
        subtitle="Aqui você pode criar uma nova sala, entrar em uma sala com um código ou escolher uma da lista de partidas."
        icon={<Home size={24} />}
      />
      <Separator className="w-full" />
      <DashboardBanner firstName={name || 'DESCONHECIDO'} />

      <section className="mt-4 grid grid-cols-1 gap-8 md:grid-cols-3">
        <DashboardOptionCard
          title="Criar uma nova partida"
          description="Minha sala, minhas regras!"
          href="/create-room"
          bgColor="teal"
          icon={<Plus />}
        />

        <DashboardPrivateRoomModal />

        <DashboardOptionCard
          title="Encontrar uma partida"
          description="Veja todas as salas esperando jogadores e entre numa."
          href="/rooms"
          bgColor="yellow"
          icon={<Search />}
        />
      </section>
    </section>
  );
}
