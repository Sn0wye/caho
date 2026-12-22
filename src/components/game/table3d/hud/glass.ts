// Shared look of the HUD: smoked glass over a dark scene, one warm accent. No
// backdrop blur anywhere: over a moving canvas the browser redoes it on every
// frame.
export const glass =
  'border border-white/10 bg-zinc-950/92 shadow-[0_8px_24px_rgba(0,0,0,0.4)]';

// The lamp-lit primary action.
export const lampButton =
  'pointer-events-auto inline-flex h-11 items-center justify-center gap-2 rounded-full bg-gradient-to-b from-amber-200 to-amber-400 px-7 text-sm font-semibold text-zinc-950 shadow-[0_0_28px_rgba(251,191,36,0.35),0_6px_18px_rgba(0,0,0,0.5)] transition hover:brightness-110 active:scale-95 disabled:pointer-events-none disabled:opacity-60';

export const quietButton =
  'pointer-events-auto inline-flex h-11 items-center justify-center gap-2 rounded-full border border-white/14 bg-zinc-800/85 px-5 text-sm font-medium text-zinc-100 transition hover:bg-zinc-700/90 active:scale-95 disabled:pointer-events-none disabled:opacity-50';

// Entrances are short and ease out; exits are shorter.
export const popIn = {
  initial: { opacity: 0, y: 12, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.1 } },
  transition: { duration: 0.16, ease: [0.22, 1, 0.36, 1] as const }
};
