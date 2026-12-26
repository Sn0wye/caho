'use client';

import { type ComponentProps, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ROOM_CODE_PATTERN } from '@/constants/room';

// The Room whose link sent a signed-out visitor to /login?room=CODE. Only a
// room code counts, so a crafted link cannot redirect to a path or a URL.
function getInvitedRoom(search: URLSearchParams) {
  const room = search.get('room');
  return room && ROOM_CODE_PATTERN.test(room) ? room : null;
}

export function getPathAfterAuth(search: string) {
  const room = getInvitedRoom(new URLSearchParams(search));
  return room ? `/room/${room}` : '/dashboard';
}

type AuthLinkProps = Omit<ComponentProps<typeof Link>, 'href'> & {
  href: '/login' | '/register';
};

// A link between the two pages that keeps the invited Room. The Suspense
// boundary lets them be prerendered, when there is no query to read yet.
export function AuthLink(props: AuthLinkProps) {
  return (
    <Suspense fallback={<Link {...props} />}>
      <InviteLink {...props} />
    </Suspense>
  );
}

function InviteLink({ href, ...props }: AuthLinkProps) {
  const room = getInvitedRoom(useSearchParams());
  return <Link href={room ? `${href}?room=${room}` : href} {...props} />;
}
