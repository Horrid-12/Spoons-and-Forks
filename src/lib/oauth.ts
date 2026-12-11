import { supabase } from './supabaseClient';
import { isAndroid } from './platform';

const OAUTH_SCHEME = 'spoonsandforks';
const OAUTH_REDIRECT = `${OAUTH_SCHEME}://auth-callback`;

const isTauri = () => '__TAURI_INTERNALS__' in window;

export async function signInWithGoogle(): Promise<void> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: isTauri() ? OAUTH_REDIRECT : window.location.origin,
      skipBrowserRedirect: true,
    },
  });
  if (error) throw error;
  if (!data.url) throw new Error('Google sign-in did not return a URL');

  if (isTauri()) {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(data.url);
  } else {
    window.location.assign(data.url);
  }
}

async function completeOAuthRedirect(url: string): Promise<void> {
  const parsed = new URL(url);
  const hash = new URLSearchParams(parsed.hash.replace(/^#/, ''));

  const failure = parsed.searchParams.get('error_description') ?? parsed.searchParams.get('error');
  if (failure) throw new Error(failure);

  const code = parsed.searchParams.get('code');
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
    return;
  }

  const accessToken = hash.get('access_token');
  const refreshToken = hash.get('refresh_token');
  if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    if (error) throw error;
    return;
  }

  throw new Error('OAuth redirect carried no session');
}

/** Listens for the OAuth deep link inside Tauri on desktop. Returns an unsubscribe function. */
export function listenForOAuthRedirect(onError: (message: string) => void): () => void {
  if (!isTauri() || isAndroid()) return () => {};

  let cancelled = false;
  let unlisten: (() => void) | undefined;

  const handle = (url: string) => {
    if (!url.startsWith(`${OAUTH_SCHEME}://`)) return;
    console.info('[oauth] deep link received:', url.replace(/code=[^&]+/, 'code=<redacted>'));
    completeOAuthRedirect(url).catch(err =>
      onError(err instanceof Error ? err.message : 'Google sign-in failed')
    );
  };

  import('@tauri-apps/plugin-deep-link')
    .then(async ({ getCurrent, onOpenUrl }) => {
      const startUrls = await getCurrent();
      startUrls?.forEach(handle);
      const un = await onOpenUrl(urls => urls.forEach(handle));
      if (cancelled) un();
      else unlisten = un;
    })
    .catch(() => {});

  return () => {
    cancelled = true;
    unlisten?.();
  };
}
