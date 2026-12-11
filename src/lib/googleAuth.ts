import { invoke } from '@tauri-apps/api/core';
import { supabase } from './supabaseClient';

interface NativeSignInResponse {
  idToken: string;
}

/** Reads the `aud` claim without verifying it; verification happens server-side in Supabase. */
function tokenAudience(idToken: string): string | undefined {
  try {
    const payload = idToken.split('.')[1];
    const decoded = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(decoded).aud;
  } catch {
    return undefined;
  }
}

/** Credential Manager reports a user-cancelled picker separately; that should not trigger a browser fallback. */
export function isGoogleSignInCancelled(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /cancel/i.test(message);
}

/**
 * Native Android sign-in: Credential Manager returns a Google ID token, which is
 * exchanged for a Supabase session with `signInWithIdToken`. No client secret involved.
 */
export async function signInWithGoogleNative(): Promise<void> {
  const serverClientId = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID;
  if (!serverClientId) {
    throw new Error('VITE_GOOGLE_WEB_CLIENT_ID is not configured');
  }

  const { idToken } = await invoke<NativeSignInResponse>('plugin:google-auth|sign_in', {
    serverClientId,
  });

  const audience = tokenAudience(idToken);
  if (audience && audience !== serverClientId) {
    throw new Error('Google ID token audience does not match the configured client ID');
  }

  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
  });
  if (error) throw error;
}
