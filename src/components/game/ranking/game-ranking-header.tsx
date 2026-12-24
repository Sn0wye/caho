import { cn } from '@/utils/cn';
import { GameRankingCollapseButton } from './game-ranking-collapse-button';
import { useGameRankingSidebarContext } from './game-ranking-sidebar';

export function GameRankingHeader() {
  const { isCollapsed } = useGameRankingSidebarContext();

  return (
    <header
      className={cn(
        'pointer-events-none absolute top-0 left-0 z-20 flex w-full items-center bg-linear-to-b from-zinc-50 via-zinc-50 to-transparent p-8 pb-16 dark:from-zinc-950 dark:via-zinc-950',
        isCollapsed ? 'justify-center' : 'justify-between'
      )}
    >
      {!isCollapsed && (
        <h2 className="text-3xl leading-none! font-bold">Ranking</h2>
      )}
      <GameRankingCollapseButton />
    </header>
  );
}
