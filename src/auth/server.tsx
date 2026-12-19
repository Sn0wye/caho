import type { PropsWithChildren } from 'react';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { api } from '@/utils/server/api';
import type { User } from '@/schemas';
import 'server-only';
import { AuthClientProvider } from './client';

// Only the user reaches the client. The session cookie is httpOnly and the
// browser sends it to the backend on its own; passing its value as a prop
// would serialize it into every page's RSC payload, readable by any script.
export async function AuthServerProvider({ children }: PropsWithChildren) {
  const user = await getUser();

  return <AuthClientProvider user={user}>{children}</AuthClientProvider>;
}

export const getUser = cache(async (): Promise<User | null> => {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get('auth_session');

  if (!sessionCookie) {
    return null;
  }

  try {
    // The server api forwards the session as a Bearer token.
    const { data } = await api.get<User>('/auth/profile');

    return data;
  } catch {
    return null;
  }
});
