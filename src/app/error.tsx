'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

type ErrorPageProps = {
  reset: () => void;
};

export default function ErrorPage({ reset }: ErrorPageProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // reset() alone renders the same failed response again; refresh() asks the
  // server for a new one.
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-10 p-8 text-center">
      <header className="flex flex-col items-center gap-3">
        <h1 className="text-4xl font-extrabold sm:text-5xl">
          Deu ruim por aqui
        </h1>
        <p className="max-w-md text-balance text-zinc-500 dark:text-zinc-400">
          Não conseguimos carregar esta página. Espere um pouco e tente de novo.
        </p>
      </header>

      <Button size="lg" onClick={retry} disabled={isPending}>
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          'Tentar novamente'
        )}
      </Button>
    </main>
  );
}
