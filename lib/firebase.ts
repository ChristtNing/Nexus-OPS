'use client';

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  doc,
  getDocFromServer,
  setLogLevel,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

function initDb(firebaseApp: FirebaseApp): Firestore {
  if (typeof window === 'undefined') {
    return getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
  }
  // Prevent background transport retry logs (e.g. auth/network-request-failed when
  // Google endpoints are blocked or offline) from triggering unhandled console errors.
  // Explicit application errors still surface via handleFirestoreError.
  setLogLevel('silent');
  try {
    return initializeFirestore(
      firebaseApp,
      {
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = initDb(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function logOutFirebase() {
  return signOut(auth);
}

/**
 * Checks whether the client network can reach Firebase Auth / Firestore before
 * initiating server reads. Returns false cleanly when offline or behind a
 * firewall that blocks Google Auth token endpoints (auth/network-request-failed).
 */
export async function canReachFirebaseCloud(timeoutMs = 5000): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  try {
    await auth.authStateReady();
    if (auth.currentUser) {
      await Promise.race([
        auth.currentUser.getIdToken(false),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('auth-token-timeout')), timeoutMs)
        ),
      ]);
    }
    return true;
  } catch {
    return false;
  }
}

async function testConnection() {
  const reachable = await canReachFirebaseCloud(5000);
  if (!reachable) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      message.includes('permission-denied') ||
      message.includes('Missing or insufficient permissions')
    ) {
      // Expected for unauthenticated startup probe against protected database.
      return;
    }
    if (
      message.includes('the client is offline') ||
      message.includes('network-request-failed') ||
      message.includes('unavailable')
    ) {
      console.warn('Nexus: Cloud Firestore currently unreachable, running in local mode.');
    }
  }
}

declare global {
  interface Window {
    __nexusFirestoreTested?: boolean;
  }
}

if (typeof window !== 'undefined' && !window.__nexusFirestoreTested) {
  window.__nexusFirestoreTested = true;
  void testConnection();
}
