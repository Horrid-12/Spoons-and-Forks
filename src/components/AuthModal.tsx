import { useState, useEffect, FormEvent } from 'react';
import { X, Loader2 } from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import { supabase } from '../lib/supabaseClient';
import { signInWithGoogle } from '../lib/oauth';
import { signInWithGoogleNative, isGoogleSignInCancelled } from '../lib/googleAuth';
import { isAndroid } from '../lib/platform';
import { Ornament } from './decor';

interface AuthModalProps { isOpen: boolean; onClose: () => void; onAuthChange: () => void; externalError?: string; hideClose?: boolean; }

export const AuthModal = ({ isOpen, onClose, onAuthChange, externalError, hideClose }: AuthModalProps) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape' && isOpen) onClose(); };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => { if (isOpen && externalError) setError(externalError); }, [isOpen, externalError]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault(); setLoading(true); setError('');
    try {
      const authPromise = mode === 'signin' ? supabase.auth.signInWithPassword({ email, password }) : supabase.auth.signUp({ email, password });
      const timeoutPromise = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Supabase is waking up (free tier). Please wait up to 2 min and try again.')), 30000));
      const { error: authError } = await Promise.race([authPromise, timeoutPromise]);
      if (authError) setError(authError.message);
      else { onAuthChange(); onClose(); }
    } catch (err) { setError(err instanceof Error ? err.message : 'Connection failed'); }
    finally { setLoading(false); }
  };

  const handleGoogle = async () => {
    setLoading(true); setError('');
    try {
      if (isAndroid()) {
        try {
          await signInWithGoogleNative();
          onAuthChange(); onClose();
          return;
        } catch (err) {
          // Consent-screen test lists, missing Play Services, or Play errors: fall back to browser.
          if (isGoogleSignInCancelled(err)) throw err;
          console.warn('[google] native sign-in failed, falling back to browser:', err);
        }
      }
      await signInWithGoogle();
      onClose();
    }
    catch (err) { setError(err instanceof Error ? err.message : 'Google sign-in failed'); }
    finally { setLoading(false); }
  };

  return (
    <AnimatedModal isOpen={isOpen} className="max-w-sm rounded-2xl p-6" style={{ backgroundColor: 'var(--card)', border: '1px solid var(--outlineVariant)' }}>
      <div className="flex items-center justify-between mb-5">
        <div><p className="coastal-kicker mb-0.5 flex items-center gap-1.5"><Ornament className="w-2 h-2" style={{ color: 'var(--citrus)' }} />Welcome to the table</p><h2 className="text-xl font-semibold">Your account</h2></div>
        {!hideClose && <button onClick={onClose} style={{ color: 'var(--onSurfaceVariant)' }} aria-label="Close"><X className="w-4 h-4" /></button>}
      </div>
      <button type="button" onClick={handleGoogle} disabled={loading} className="w-full font-semibold text-sm rounded-xl py-3 mb-4 disabled:opacity-50 flex items-center justify-center gap-2" style={{ background: 'var(--surfaceContainerLowest)', border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)' }}>
        <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
          <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.86c2.26-2.09 3.56-5.17 3.56-8.87z" />
          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24z" />
          <path fill="#FBBC05" d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.29a11.99 11.99 0 0 0 0 10.76l3.98-3.09z" />
          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.7 0 3.99 2.47 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z" />
        </svg>
        Continue with Google
      </button>
      <div className="flex items-center gap-3 mb-4" style={{ color: 'var(--onSurfaceVariant)' }}>
        <span className="flex-1 h-px" style={{ background: 'var(--outlineVariant)' }} />
        <span className="text-[10px] uppercase tracking-widest">or</span>
        <span className="flex-1 h-px" style={{ background: 'var(--outlineVariant)' }} />
      </div>
      <form onSubmit={handleSubmit} className="space-y-4">
        <input type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} required className="w-full rounded-xl px-3 py-3 text-sm focus:outline-none" style={{ background: 'var(--surfaceContainerLowest)', border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)' }} />
        <input type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} required minLength={6} className="w-full rounded-xl px-3 py-3 text-sm focus:outline-none" style={{ background: 'var(--surfaceContainerLowest)', border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)' }} />
        {error && <p className="text-xs" style={{ color: 'var(--error)' }}>{error}</p>}
        <button type="submit" disabled={loading} className="w-full font-bold text-sm rounded-xl py-3 disabled:opacity-50 flex items-center justify-center gap-2" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>{loading && <Loader2 className="w-4 h-4 animate-spin" />}{mode === 'signin' ? 'Sign in' : 'Create account'}</button>
      </form>
      <p className="mt-5 text-center text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
        {mode === 'signin' ? <>New around here?{' '}<button onClick={() => { setMode('signup'); setError(''); }} className="underline font-semibold" style={{ color: 'var(--accent)' }}>Create an account</button></> : <>Already registered?{' '}<button onClick={() => { setMode('signin'); setError(''); }} className="underline font-semibold" style={{ color: 'var(--accent)' }}>Sign in</button></>}
      </p>
    </AnimatedModal>
  );
};
