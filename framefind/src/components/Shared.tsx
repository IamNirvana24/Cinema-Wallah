import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, Film, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export function Page({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className="page"
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
    >
      {children}
    </motion.div>
  );
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · Cinema Wallah`;
  }, [title]);
}

export function State({
  loading,
  error,
  onRetry,
  children,
}: {
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  const Icon = loading ? LoaderCircle : error ? AlertCircle : Film;
  return (
    <div className={'state-panel ' + (error ? 'state-error' : '')} role={error ? 'alert' : 'status'}>
      <Icon size={22} className={loading ? 'spin' : ''} />
      <div>
        <p>{loading ? 'Loading films…' : error || children || 'No films found.'}</p>
        {error && onRetry && (
          <button className="button secondary" onClick={onRetry}>Try again</button>
        )}
      </div>
    </div>
  );
}

export function SkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="movie-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div className="skeleton-card" key={i}>
          <div className="skeleton-poster" />
          <div className="skeleton-line" />
          <div className="skeleton-line short" />
        </div>
      ))}
    </div>
  );
}

export function GenreBar({
  genres,
  selected,
  onChange,
  layout = 'bar',
}: {
  genres: string[];
  selected: string;
  onChange: (genre: string) => void;
  layout?: 'bar' | 'list';
}) {
  return (
    <div className={layout === 'list' ? 'genre-list' : 'genre-bar'} role="group" aria-label="Filter by genre">
      {['', ...genres].map((genre) => (
        <button
          key={genre || 'all'}
          className={'genre-chip ' + (selected === genre ? 'chosen' : '')}
          aria-pressed={selected === genre}
          onClick={() => onChange(genre)}
        >
          {genre || 'All genres'}
        </button>
      ))}
    </div>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  link,
  label,
}: {
  eyebrow?: string;
  title: string;
  link?: string;
  label?: string;
}) {
  return (
    <div className="section-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h2>{title}</h2>
      </div>
      {link && (
        <Link className="text-link" to={link}>
          {label || 'See more'} <span aria-hidden="true">→</span>
        </Link>
      )}
    </div>
  );
}

export function useRequest<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setData(null);
    load(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch((err: Error) => {
        if (!controller.signal.aborted) setError(err.message || 'Unable to load films.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [key, attempt]);

  return { data, loading, error, retry: () => setAttempt((value) => value + 1) };
}
