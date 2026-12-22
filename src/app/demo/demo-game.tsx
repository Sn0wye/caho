'use client';

import { useEffect } from 'react';
import { GAME_LAYOUTS, useGameLayout } from '@/components/game/use-game-layout';
import { DemoGameProvider } from '@/hooks/demo-game';
import type { DemoOptions } from '@/hooks/demo-room';
import { Game } from '../(protected)/room/[roomCode]/game';

type DemoGameProps = {
  options: DemoOptions;
  layout: string | null;
};

export function DemoGame({ options, layout }: DemoGameProps) {
  useEffect(() => {
    const forced = GAME_LAYOUTS.find(candidate => candidate === layout);
    if (forced) useGameLayout.setState({ layout: forced });
  }, [layout]);

  return (
    <DemoGameProvider options={options}>
      <Game />
    </DemoGameProvider>
  );
}
