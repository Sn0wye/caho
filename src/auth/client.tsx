'use client';

import { createContext, type ReactNode, useContext } from 'react';
import type { User } from '@/schemas';

type Props = {
  children?: ReactNode;
  user: User | null;
};

type AuthContextType = {
  user: User | null;
  isAuthenticated: boolean;
};

const AuthContext = createContext({} as AuthContextType);

// Read straight from props (not useState) so router.refresh() after a profile
// update reaches every consumer.
export function AuthClientProvider({ user, children }: Props) {
  return (
    <AuthContext.Provider value={{ user, isAuthenticated: !!user }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  return ctx;
}

export function useUser() {
  const { user } = useAuth();
  return { user };
}
