'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useGame } from '@/hooks/game';
import type { WhiteCard } from '@/schemas';
import { BlackCard } from '../../cards/black-card';
import { useTable3D } from '../store';
import { type Stage, useJudge } from '../use-table';
import { popIn } from './glass';

/**
 * Top-right: the card on the table under this Player's pointer, upright and
 * full size, as the finished sentence. Always on the same side, so it doesn't
 * jump around while the pointer goes over the answers. Only on this screen,
 * and off with a button (see TableControls).
 */
export function CardPreview({ stage }: { stage: Stage }) {
  const answers = usePreviewedAnswers(stage);
  const isRound = stage.kind === 'playing' || stage.kind === 'judging';

  return (
    <div className="absolute top-4 right-4">
      <AnimatePresence>
        {isRound && answers && (
          <motion.div
            key="preview"
            {...popIn}
            data-testid="card-preview"
            className="origin-top-right"
          >
            <BlackCard
              card={stage.round.blackCard}
              answers={answers}
              className="shadow-[0_16px_40px_rgba(0,0,0,0.6)]"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// The White Cards to fill in, or null with nothing to preview.
function usePreviewedAnswers(stage: Stage): WhiteCard[] | null {
  const hoveredAnswer = useTable3D(state => state.hoveredAnswer);
  const isRoundHovered = useTable3D(state => state.isRoundHovered);
  const isDragging = useTable3D(state => state.isDragging);
  const hasPreview = useTable3D(state => state.hasPreview);
  const { hasPlayed, playedCards, selectedCards } = useGame();
  const { answers } = useJudge();

  if (isDragging || !hasPreview) return null;
  if (stage.kind === 'judging' && hoveredAnswer !== null) {
    return answers[hoveredAnswer]?.whiteCards ?? null;
  }
  if (stage.kind === 'playing' && isRoundHovered) {
    return hasPlayed ? playedCards : selectedCards;
  }
  return null;
}
