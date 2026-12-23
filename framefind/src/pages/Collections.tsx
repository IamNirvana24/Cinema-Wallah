import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Bookmark, Check, Heart, Plus, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import MovieCard from '../components/MovieCard';
import { Page, State, useTitle } from '../components/Shared';
import { createCollection, deleteCollection, getCollection, renameCollection } from '../lib/api';
import { useLibrary } from '../components/LibraryContext';
import type { CustomCollection, Movie } from '../types';

type LibraryView = 'watchlist' | 'watched' | 'favorites' | 'liked' | 'disliked' | `collection:${number}`;

export default function Collections() {
  const { items, collections, loading, error, refresh } = useLibrary();
  const [view, setView] = useState<LibraryView>('watchlist');
  const [activeCollection, setActiveCollection] = useState<CustomCollection | null>(null);
  const [collectionLoading, setCollectionLoading] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useTitle('Collections');

  const collectionId = view.startsWith('collection:') ? Number(view.slice('collection:'.length)) : null;
  useEffect(() => {
    let active = true;
    setActiveCollection(null);
    if (collectionId == null) { setCollectionLoading(false); return () => { active = false; }; }
    setCollectionLoading(true);
    getCollection(collectionId)
      .then(({ collection }) => { if (active) setActiveCollection(collection); })
      .catch((cause: unknown) => { if (active) setNotice(cause instanceof Error ? cause.message : 'Could not load this collection.'); })
      .finally(() => { if (active) setCollectionLoading(false); });
    return () => { active = false; };
  }, [collectionId]);

  const saved = useMemo(() => Object.values(items), [items]);
  let movies: Movie[] = [];
  if (view === 'watchlist') movies = saved.filter((item) => item.watchlist).map((item) => item.movie);
  else if (view === 'watched') movies = saved.filter((item) => item.watched).map((item) => item.movie);
  else if (view === 'favorites') movies = saved.filter((item) => item.favorite).map((item) => item.movie);
  else if (view === 'liked') movies = saved.filter((item) => item.preference === 'like').map((item) => item.movie);
  else if (view === 'disliked') movies = saved.filter((item) => item.preference === 'dislike').map((item) => item.movie);
  else movies = activeCollection?.movies || [];
  const currentCollection = collectionId == null ? null : collections.find((item) => item.collection_id === collectionId) || null;

  async function submitCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true); setNotice('');
    try {
      if (collectionId == null) {
        const { collection } = await createCollection(clean);
        await refresh();
        setView(`collection:${collection.collection_id}`);
        setName('');
        setNotice('Collection created.');
      } else {
        await renameCollection(collectionId, clean);
        await refresh();
        const { collection } = await getCollection(collectionId);
        setActiveCollection(collection);
        setName('');
        setNotice('Collection renamed.');
      }
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : 'Could not save the collection.'); }
    finally { setBusy(false); }
  }

  async function removeCurrentCollection() {
    if (collectionId == null || busy || !window.confirm(`Delete “${currentCollection?.name || 'this collection'}”? Its movies will be removed from the collection.`)) return;
    setBusy(true); setNotice('');
    try {
      await deleteCollection(collectionId);
      await refresh();
      setView('watchlist');
      setNotice('Collection deleted.');
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : 'Could not delete the collection.'); }
    finally { setBusy(false); }
  }

  const builtins = [
    { key: 'watchlist' as const, label: 'Watchlist', icon: Bookmark, count: saved.filter((item) => item.watchlist).length },
    { key: 'watched' as const, label: 'Watched', icon: Check, count: saved.filter((item) => item.watched).length },
    { key: 'favorites' as const, label: 'Favorites', icon: Heart, count: saved.filter((item) => item.favorite).length },
    { key: 'liked' as const, label: 'Liked Movies', icon: ThumbsUp, count: saved.filter((item) => item.preference === 'like').length },
    { key: 'disliked' as const, label: 'Disliked Movies', icon: ThumbsDown, count: saved.filter((item) => item.preference === 'dislike').length },
  ];
  const heading = view === 'watchlist' ? 'Watchlist' : view === 'watched' ? 'Watched' : view === 'favorites' ? 'Favorites' : view === 'liked' ? 'Liked Movies' : view === 'disliked' ? 'Disliked Movies' : activeCollection?.name || currentCollection?.name || 'Collection';

  return (
    <Page>
      <header className="page-intro collection-intro">
        <p className="eyebrow">Your cinema shelf</p>
        <h1>Collections &amp; watchlist</h1>
        <p>Keep your watchlist, watched films, favorites, and movie opinions together.</p>
      </header>

      <div className="collection-layout">
        <aside className="collection-sidebar" aria-label="Your movie lists">
          <p className="eyebrow">Your library</p>
          {builtins.map(({ key, label, icon: Icon, count }) => (
            <button key={key} className={'collection-nav-item' + (view === key ? ' active' : '')} onClick={() => { setView(key); setNotice(''); }}>
              <Icon size={17} /> <span>{label}</span><b>{count}</b>
            </button>
          ))}
          <p className="eyebrow custom-label">Custom collections</p>
          {collections.map((collection) => (
            <button key={collection.collection_id} className={'collection-nav-item' + (view === `collection:${collection.collection_id}` ? ' active' : '')}
              onClick={() => { setView(`collection:${collection.collection_id}`); setNotice(''); }}>
              <span className="collection-dot" /> <span className="collection-nav-name">{collection.name}</span><b>{collection.movie_count || 0}</b>
            </button>
          ))}
          {!collections.length && <p className="collection-hint">Create a collection for a theme, director, or movie night.</p>}
        </aside>

        <section className="collection-content">
          <div className="collection-heading">
            <div>
              <p className="eyebrow">{collectionId == null ? 'Saved films' : 'Personal collection'}</p>
              <h2>{heading}</h2>
            </div>
            {collectionId != null && <button className="button secondary collection-delete" disabled={busy} onClick={removeCurrentCollection}><Trash2 size={15} /> Delete collection</button>}
          </div>

          <form className="collection-form" onSubmit={submitCollection}>
            <label className="sr-only" htmlFor="collection-name">{collectionId == null ? 'New collection name' : 'Rename collection'}</label>
            <input id="collection-name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)}
              placeholder={collectionId == null ? 'Create a collection…' : 'Rename this collection…'} />
            <button type="submit" className="button primary" disabled={busy || !name.trim()}>
              {collectionId == null ? <><Plus size={16} /> Create collection</> : 'Rename'}
            </button>
          </form>
          {notice && <p className="collection-notice" role="status">{notice}</p>}
          {error ? <State error={error} onRetry={refresh} /> : loading || collectionLoading ? <div className="collection-empty">Loading your library…</div> : movies.length ? (
            <div className="movie-grid collection-grid">
              {movies.map((movie) => <MovieCard key={movie.id} movie={movie} collectionId={collectionId || undefined} />)}
            </div>
          ) : (
            <div className="collection-empty">
              <span className="collection-empty-icon"><Bookmark size={23} /></span>
              <h3>{view === 'watchlist' ? 'Your watchlist is waiting' : view === 'liked' ? 'No liked movies yet' : view === 'disliked' ? 'No disliked movies yet' : `No films in ${heading.toLowerCase()} yet`}</h3>
              <p>{view === 'liked' || view === 'disliked' ? 'Use the like and dislike controls on any movie card or movie details page.' : 'Save movies from Explore or a movie details page, and they’ll appear here across restarts.'}</p>
              <Link className="button secondary" to="/explore">Explore movies</Link>
            </div>
          )}
        </section>
      </div>
    </Page>
  );
}
