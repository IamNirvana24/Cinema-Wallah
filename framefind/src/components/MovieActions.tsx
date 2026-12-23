import { useRef, useState } from 'react';
import { Bookmark, Check, FolderPlus, Heart, Plus, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { addMovieToCollection, removeMovieFromCollection } from '../lib/api';
import { useLibrary } from './LibraryContext';
import type { Movie, MoviePreference } from '../types';

export default function MovieActions({ movie, collectionId, compact = false }: {
  movie: Movie;
  collectionId?: number;
  compact?: boolean;
}) {
  const { items, collections, setStatus, refresh } = useLibrary();
  const [pending, setPending] = useState('');
  const [message, setMessage] = useState('');
  const menu = useRef<HTMLDetailsElement>(null);
  const state = items[movie.id];

  async function run(key: string, action: () => Promise<void>, success: string) {
    if (pending) return;
    setPending(key);
    setMessage('');
    try { await action(); setMessage(success); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Could not save this change.'); }
    finally { setPending(''); }
  }

  const toggle = (key: 'watchlist' | 'watched' | 'favorite', label: string) =>
    run(key, () => setStatus(movie.id, { [key]: !state?.[key] }), state?.[key] ? `${label} removed` : `${label} saved`);
  const togglePreference = (preference: MoviePreference) => {
    const next = state?.preference === preference ? null : preference;
    const label = preference === 'like' ? 'Like' : 'Dislike';
    run('preference', () => setStatus(movie.id, { preference: next }), next ? `${label} saved` : `${label} removed`);
  };

  return (
    <div className={'movie-actions' + (compact ? ' movie-actions-compact' : '')} aria-label={'Actions for ' + movie.title}>
      <button type="button" className={state?.watchlist ? 'movie-action selected' : 'movie-action'}
        aria-label={state?.watchlist ? 'Remove from watchlist' : 'Add to watchlist'} aria-pressed={Boolean(state?.watchlist)}
        disabled={Boolean(pending)} onClick={() => toggle('watchlist', 'Watchlist')}>
        <Bookmark size={15} fill={state?.watchlist ? 'currentColor' : 'none'} />
        {!compact && (state?.watchlist ? 'In watchlist' : 'Watchlist')}
      </button>
      <button type="button" className={state?.watched ? 'movie-action selected' : 'movie-action'}
        aria-label={state?.watched ? 'Mark as unwatched' : 'Mark as watched'} aria-pressed={Boolean(state?.watched)}
        disabled={Boolean(pending)} onClick={() => toggle('watched', 'Watched')}>
        <Check size={15} /> {!compact && (state?.watched ? 'Watched' : 'Mark watched')}
      </button>
      <button type="button" className={state?.favorite ? 'movie-action selected' : 'movie-action'}
        aria-label={state?.favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={Boolean(state?.favorite)}
        disabled={Boolean(pending)} onClick={() => toggle('favorite', 'Favorite')}>
        <Heart size={15} fill={state?.favorite ? 'currentColor' : 'none'} /> {!compact && (state?.favorite ? 'Favorite' : 'Favorite')}
      </button>
      <button type="button" className={'movie-action preference-like' + (state?.preference === 'like' ? ' selected' : '')}
        aria-label={state?.preference === 'like' ? 'Remove like' : 'Like movie'} aria-pressed={state?.preference === 'like'}
        disabled={Boolean(pending)} onClick={() => togglePreference('like')}>
        <ThumbsUp size={15} fill={state?.preference === 'like' ? 'currentColor' : 'none'} /> {!compact && 'Like'}
      </button>
      <button type="button" className={'movie-action preference-dislike' + (state?.preference === 'dislike' ? ' selected' : '')}
        aria-label={state?.preference === 'dislike' ? 'Remove dislike' : 'Dislike movie'} aria-pressed={state?.preference === 'dislike'}
        disabled={Boolean(pending)} onClick={() => togglePreference('dislike')}>
        <ThumbsDown size={15} fill={state?.preference === 'dislike' ? 'currentColor' : 'none'} /> {!compact && 'Dislike'}
      </button>
      {collectionId ? (
        <button type="button" className="movie-action" disabled={Boolean(pending)}
          onClick={() => run('collection', async () => { await removeMovieFromCollection(collectionId, movie.id); await refresh(); }, 'Removed from collection')}>
          <X size={15} /> {!compact && 'Remove from collection'}
        </button>
      ) : (
        <details className="collection-action" ref={menu}>
          <summary className="movie-action" aria-label="Add to collection"><FolderPlus size={15} />{!compact && 'Collection'}</summary>
          <div className="collection-menu">
            {collections.length ? collections.map((collection) => (
              <button type="button" key={collection.collection_id} disabled={Boolean(pending)}
                onClick={() => run('collection', async () => {
                  await addMovieToCollection(collection.collection_id, movie.id);
                  await refresh();
                  if (menu.current) menu.current.open = false;
                }, `Added to ${collection.name}`)}>
                <Plus size={14} /> {collection.name}
              </button>
            )) : <p>No collections yet.</p>}
            <Link to="/collections" onClick={() => { if (menu.current) menu.current.open = false; }}>
              Create a collection
            </Link>
          </div>
        </details>
      )}
      {pending && <span className="action-feedback" role="status">Saving…</span>}
      {!pending && message && <span className="action-feedback" role="status">{message}</span>}
    </div>
  );
}
