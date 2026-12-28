'use client';

import { useCallback, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from '@/components/ui/use-toast';
import { getApiErrorMessage } from '@/utils/game-api';
import { useGame } from '@/hooks/game';

// The judging phase's answers and the Judge's pick, shared by the flat and
// 3D layouts.
export function useJudgePick() {
  const { round, isJudge, actions } = useGame();
  const [chosenAnswerId, setChosenAnswerId] = useState<string | null>(null);

  // Sorted by id (random cuid) so the order doesn't reveal who played first,
  // and every client sees the same table.
  const answers = useMemo(
    () =>
      [...(round?.playedCards ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
    [round?.playedCards]
  );

  // The 3D table keeps this hook mounted all game. An answer's id exists in one
  // Round only, so an old pick matches nothing; a Player's id would match again.
  const chosenPlayerId =
    answers.find(answer => answer.id === chosenAnswerId)?.player.id ?? null;
  const setChosenPlayerId = useCallback(
    (playerId: string | null) =>
      setChosenAnswerId(
        answers.find(answer => answer.player.id === playerId)?.id ?? null
      ),
    [answers]
  );

  const { mutate: confirmWinner, isPending } = useMutation({
    mutationFn: (playerId: string) => actions.pickWinner(playerId),
    onError: error => {
      toast({
        variant: 'destructive',
        title: 'Não deu pra escolher o vencedor',
        description: getApiErrorMessage(error)
      });
    }
  });

  return {
    round,
    isJudge,
    answers,
    chosenPlayerId,
    setChosenPlayerId,
    confirmWinner,
    isPending
  };
}
