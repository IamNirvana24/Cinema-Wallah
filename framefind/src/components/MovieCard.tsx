import { useState } from 'react';
import { Film, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Movie } from '../types';
import { posterSource, ratingLabel, year } from '../lib/api';
import MovieActions from './MovieActions';

export function Poster({ movie, className = '', priority = false }: { movie: Movie; className?: string; priority?: boolean }) {
  const src = posterSource(movie.poster_url);
  const [imageState, setImageState] = useState<{ src: string; status: 'loaded' | 'failed' } | null>(null);
  const loaded = Boolean(src) && imageState?.src === src && imageState.status === 'loaded';
  const failed = Boolean(src) && imageState?.src === src && imageState.status === 'failed';
  const showImage = Boolean(src) && !failed;
  return (
    <div className={'poster-art ' + className + (showImage && !loaded ? ' poster-loading' : '')}>
      <div className="poster-fallback" aria-hidden={showImage && loaded}>
        <Film size={28} />
        <span>{movie.title}</span>
      </div>
      {showImage && (
        <img
          key={src}
          className={loaded ? 'poster-loaded' : ''}
          src={src!}
          alt={'Poster for ' + movie.title}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'low'}
          onLoad={() => setImageState({ src: src!, status: 'loaded' })}
          onError={() => setImageState({ src: src!, status: 'failed' })}
        />
      )}
    </div>
  );
}

export function moviePath(movie: Movie, sourceId?: number) {
  return '/movie/' + movie.id + (sourceId ? '?from=' + sourceId : '');
}

export default function MovieCard({ movie, sourceId, collectionId }: { movie: Movie; sourceId?: number; collectionId?: number }) {
  const rating = ratingLabel(movie);
  return (
    <article className="movie-card">
      <Link to={moviePath(movie, sourceId)} className="card-link" aria-label={'View details for ' + movie.title}>
        <div className="card-image">
          <Poster key={movie.id} movie={movie} />
          {rating && (
            <span className="rating">
              <Star size={13} fill="currentColor" /> {rating}
            </span>
          )}
        </div>
        <div className="card-info">
          <h3>{movie.title}</h3>
          <p>{year(movie)} <span>·</span> {movie.genres.slice(0, 2).join(' / ') || 'Uncategorised'}</p>
          {movie.similarity != null && movie.recommendation_mode === 'personalized' && movie.ranking_score != null ? (
            <div className="similarity personalized-card-score">
              <strong>Personalized rank {movie.ranking_score.toFixed(3)}</strong>
              <small>Content cosine {movie.similarity.toFixed(3)}</small>
            </div>
          ) : movie.similarity != null ? (
            <div className="similarity">{movie.similarity.toFixed(3)} cosine</div>
          ) : null}
          <span className="card-action">View details</span>
        </div>
      </Link>
      <MovieActions movie={movie} compact collectionId={collectionId} />
    </article>
  );
}
