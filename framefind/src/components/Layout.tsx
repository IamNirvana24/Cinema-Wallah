import { useEffect, useState } from 'react';
import { Bookmark, Clapperboard, Compass, Film, Home, Menu, Sparkles, X, BookOpen } from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { searchMovies } from '../lib/api';

const links = [
  { label: 'Home', path: '/', icon: Home },
  { label: 'Recommend', path: '/recommend', icon: Sparkles },
  { label: 'Explore', path: '/explore', icon: Compass },
  { label: 'Collections', path: '/collections', icon: Bookmark },
  { label: 'About the Model', path: '/about', icon: BookOpen },
];

export default function Layout() {
  const location = useLocation();
  const [menu, setMenu] = useState(false);
  const [online, setOnline] = useState<boolean | null>(null);
  const [model, setModel] = useState('');
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch((import.meta.env.VITE_API_BASE || '/api') + '/health', {
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!controller.signal.aborted) {
          setOnline(response.ok);
          setModel(typeof data.model_name === 'string' ? data.model_name : '');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setOnline(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    searchMovies({ limit: '1' }, controller.signal)
      .then((data) => setCount(data.count))
      .catch(() => {});
    return () => controller.abort();
  }, [online]);

  useEffect(() => {
    setMenu(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const current = links.find((item) => item.path === location.pathname)?.label
    || (location.pathname.startsWith('/movie/') ? 'Movie details' : 'Cinema Wallah');

  return (
    <div className="app-shell">
      <header className="mobile-header">
        <NavLink to="/" className="brand">
          <span className="brand-mark"><Clapperboard size={20} /></span>
          <b>Cinema Wallah</b>
        </NavLink>
        <button className="icon-button" aria-label={menu ? 'Close navigation' : 'Open navigation'} onClick={() => setMenu(!menu)}>
          {menu ? <X /> : <Menu />}
        </button>
      </header>
      {menu && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMenu(false)} />}
      <aside className={'sidebar ' + (menu ? 'sidebar-open' : '')}>
        <NavLink to="/" className="brand">
          <span className="brand-mark"><Clapperboard size={22} /></span>
          <b>Cinema Wallah</b>
        </NavLink>
        <div className="nav-caption">Discover</div>
        <nav aria-label="Main navigation">
          {links.map(({ label, path, icon: Icon }) => (
            <NavLink key={path} to={path} end={path === '/'} className={({ isActive }) => 'nav-link ' + (isActive ? 'active' : '')}>
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <Film size={28} strokeWidth={1.25} aria-hidden="true" />
          <p>{count != null ? `${count.toLocaleString()} films in the catalog` : 'TMDB 5000 catalog'}</p>
          <span>{model || 'Content-based engine'}</span>
        </div>
      </aside>
      <main className="main">
        <div className="topbar">
          <div><span>Cinema Wallah</span><b>/</b>{current}</div>
          <span className={'engine-status ' + (online === false ? 'offline' : '')}>
            <i />
            {online === null ? 'Connecting' : online ? 'Engine online' : 'Engine offline'}
          </span>
        </div>
        <Outlet />
      </main>
    </div>
  );
}
