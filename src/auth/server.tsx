import { cache } from 'react';
import { cookies } from 'next/headers';
import { isAxiosError } from 'axios';
import { api } from '@/utils/server/api';
import type { User } from '@/schemas';
import 'server-only';

// Null means "not signed in", and callers send the player to the login form.
// Any other failure throws, so an outage never looks like a sign-out.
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
  } catch (error) {
    if (!isAxiosError(error)) throw error;

    // The backend's answer for an expired or unknown session.
    if (error.response?.status === 401) return null;

    // A new error without `cause`: Next logs what is thrown here, and the axios
    // error holds the session token and the proxy secret.
    throw new Error(
      `GET /auth/profile failed: ${error.response?.status ?? error.code}`
    );
  }
});
