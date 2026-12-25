import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, firebaseProjectInfo, googleProvider, testConnection } from '../lib/firebase';
import { ensureUserProfileDoc } from '../lib/firestoreSync';

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  connected: boolean | null;
  authError: string | null;
  projectId: string;
  databaseId: string;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  recheckConnection: () => Promise<boolean>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void testConnection().then((ok) => {
      if (active) setConnected(ok);
    });
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void ensureUserProfileDoc(nextUser).catch((err) => {
          console.error('Failed to ensure user profile:', err);
        });
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user) {
        await ensureUserProfileDoc(cred.user);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر Google';
      setAuthError(message);
      throw err;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const recheckConnection = useCallback(async () => {
    const ok = await testConnection();
    setConnected(ok);
    return ok;
  }, []);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        signingIn,
        connected,
        authError,
        projectId: firebaseProjectInfo.projectId,
        databaseId: firebaseProjectInfo.databaseId,
        signInWithGoogle,
        signOutUser,
        recheckConnection,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used within FirebaseProvider');
  }
  return ctx;
}
