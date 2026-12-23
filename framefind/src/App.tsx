import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import About from './pages/About';
import Explore from './pages/Explore';
import Home from './pages/Home';
import MoviePage from './pages/Movie';
import NotFound from './pages/NotFound';
import Recommend from './pages/Recommend';
import Collections from './pages/Collections';
import { LibraryProvider } from './components/LibraryContext';
import Login from './pages/Login';
import { AUTH_REQUIRED_EVENT, getAuthStatus, loginOwner, logoutOwner } from './lib/api';

export default function App() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [authNotice, setAuthNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const sessionExpired = () => {
      setAuthenticated(false);
      setAuthNotice('Your owner session has ended. Sign in again to continue.');
    };
    window.addEventListener(AUTH_REQUIRED_EVENT, sessionExpired);
    getAuthStatus(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setAuthenticated(result.authenticated);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAuthenticated(false);
          setAuthNotice('Could not check the owner session. Make sure the backend is running, then sign in.');
        }
      });
    return () => {
      controller.abort();
      window.removeEventListener(AUTH_REQUIRED_EVENT, sessionExpired);
    };
  }, []);

  async function signIn(password: string) {
    const result = await loginOwner(password);
    setAuthNotice('');
    setAuthenticated(result.authenticated);
  }

  async function signOut() {
    await logoutOwner();
    setAuthNotice('');
    setAuthenticated(false);
  }

  if (authenticated === null) {
    return <main className="auth-screen" role="status"><div className="auth-card auth-checking">Checking owner session…</div></main>;
  }

  if (!authenticated) return <Login onLogin={signIn} notice={authNotice} />;

  return (
    <BrowserRouter>
      <LibraryProvider>
        <Routes>
          <Route element={<Layout onLogout={signOut} />}>
            <Route index element={<Home />} />
            <Route path="recommend" element={<Recommend />} />
            <Route path="explore" element={<Explore />} />
            <Route path="collections" element={<Collections />} />
            <Route path="movie/:id" element={<MoviePage />} />
            <Route path="about" element={<About />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </LibraryProvider>
    </BrowserRouter>
  );
}
