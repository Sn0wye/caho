'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Ban, Trophy } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useGame } from '@/hooks/game';
import { GAVEL_HIT } from '../tempo';
import type { Stage } from '../use-table';
import { glass } from './glass';

/** Upper-third banner for a Round's result; the celebration is in 3D. */
export function ResultBanner({ stage }: { stage: Stage }) {
  const { currentPlayer } = useGame();
  const result = stage.kind === 'result' ? stage.result : null;

  const isPicked = !!result && result.reason === 'picked' && !!result.winner;
  const isMine = !!result && result.winnerId === currentPlayer?.id;
  const score = result?.newScore ?? 0;

  return (
    <div className="absolute inset-x-0 top-[17%] flex justify-center px-4">
      <AnimatePresence>
        {result && (
          <motion.div
            key={result.roundNumber}
            initial={{ opacity: 0, y: -18, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, transition: { duration: 0.12 } }}
            // Lands with the gavel.
            transition={{
              type: 'spring',
              stiffness: 620,
              damping: 30,
              delay: isPicked ? GAVEL_HIT : 0
            }}
            className={cn(
              glass,
              'flex items-center gap-4 rounded-3xl px-6 py-4',
              isPicked && 'border-amber-300/30'
            )}
          >
            <span
              className={cn(
                'flex size-12 shrink-0 items-center justify-center rounded-full',
                isPicked
                  ? 'bg-amber-300/15 text-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.35)]'
                  : 'bg-white/8 text-zinc-400'
              )}
            >
              {isPicked ? <Trophy size={24} /> : <Ban size={24} />}
            </span>
            <div className="flex max-w-md flex-col">
              <span className="font-mono text-[10px] tracking-wide text-zinc-500 uppercase">
                Rodada {result.roundNumber}
              </span>
              <h2 className="text-2xl leading-tight font-bold text-zinc-50">
                {isPicked
                  ? isMine
                    ? 'Você levou essa!'
                    : `${result.winner?.player.username} levou essa!`
                  : 'Rodada anulada'}
              </h2>
              <p className="text-sm text-zinc-400">
                {isPicked
                  ? `Agora com ${score} ${score === 1 ? 'ponto' : 'pontos'}. Que orgulho... ou não.`
                  : 'O juiz sumiu ou ninguém jogou a tempo. Ninguém pontua, e o próximo juiz assume.'}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Clique na mesa para continuar
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
