import type * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/utils/cn';

const badgeVariants = cva(
  'inline-flex items-center justify-center rounded-sm border border-zinc-200 font-bold transition-colors focus:ring-2 focus:ring-zinc-400 focus:ring-offset-2 focus:outline-hidden dark:border-zinc-800 dark:focus:ring-zinc-800',
  {
    variants: {
      variant: {
        default:
          'border-transparent bg-zinc-900 text-zinc-50 dark:border-transparent dark:bg-zinc-50 dark:text-zinc-900',
        secondary:
          'border-transparent bg-zinc-100 text-zinc-900 dark:border-transparent dark:bg-zinc-900 dark:text-zinc-400',
        destructive:
          'border-transparent bg-red-400 text-zinc-50 dark:border-transparent',
        outline: 'text-zinc-950 dark:text-zinc-50',
        teal: 'border-none bg-teal-500 text-white',
        orange: 'border-none bg-orange-400 text-white',
        tealOrange:
          'border-none bg-[linear-gradient(to_right,#14b8a6_50%,#fb923c_50%)] text-white',
        ghost:
          'border-none bg-zinc-200 text-zinc-400 dark:bg-zinc-900 dark:text-zinc-700'
      },
      size: {
        default: 'px-2 py-1 text-xs',
        avatar: 'text-2xs w-full p-1 leading-none!',
        fit: 'w-fit px-2 py-1 text-xs'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
);

export type BadgeVariants = VariantProps<typeof badgeVariants>;

export interface BadgeProps
  extends React.ComponentProps<'div'>, BadgeVariants {}

function Badge({ className, variant, size, ...props }: BadgeProps) {
  return (
    <div
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
