import { useState } from 'react';
import type { FormEvent } from 'react';
import { Clapperboard, Eye, EyeOff, LockKeyhole } from 'lucide-react';

export default function Login({ onLogin, notice }: {
  onLogin: (password: string) => Promise<void>;
  notice?: string;
}) {
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await onLogin(password);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="login-title">
        <div className="auth-brand">
          <span className="brand-mark"><Clapperboard size={22} /></span>
          <span>Cinema Wallah</span>
        </div>
        <p className="eyebrow">Private movie library</p>
        <h1 id="login-title">Welcome back</h1>
        <p className="auth-copy">Sign in to open your recommendations, collections, and saved movie preferences.</p>
        {notice && <p className="auth-notice" role="status">{notice}</p>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <form className="auth-form" onSubmit={submit}>
          <label htmlFor="owner-password">Owner password</label>
          <div className="auth-password">
            <LockKeyhole size={18} aria-hidden="true" />
            <input
              id="owner-password"
              type={visible ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              autoFocus
            />
            <button
              className="password-visibility"
              type="button"
              aria-label={visible ? 'Hide password' : 'Show password'}
              aria-pressed={visible}
              onClick={() => setVisible((current) => !current)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          <button className="button primary auth-submit" type="submit" disabled={loading || !password}>
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="auth-footnote">Owner access only. Your password is not saved in this browser.</p>
      </section>
    </main>
  );
}
