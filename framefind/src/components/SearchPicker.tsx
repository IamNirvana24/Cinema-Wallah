import { useEffect, useId, useState } from 'react';
import { ArrowRight, Search, X } from 'lucide-react';
import { searchMovies, year } from '../lib/api';
import type { Movie } from '../types';
import { Poster } from './MovieCard';

interface Props {
  onChoose: (movie: Movie) => void;
  compact?: boolean;
  buttonLabel?: string;
}

export default function SearchPicker({ onChoose, compact = false, buttonLabel = 'Get recommendations' }: Props) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Movie | null>(null);
  const [results, setResults] = useState<Movie[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(-1);
  const id = useId();

  useEffect(() => {
    if (!query.trim() || selected) {
      setResults([]);
      setLoading(false);
      setError('');
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setActive(-1);
    const timer = window.setTimeout(() => {
      searchMovies({ q: query.trim(), limit: '8' }, controller.signal)
        .then((data) => setResults(data.results))
        .catch((err: Error) => {
          if (!controller.signal.aborted) {
            setResults([]);
            setError(err.message);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, selected]);

  function choose(movie: Movie) {
    setSelected(movie);
    setQuery(movie.title);
    setOpen(false);
    setActive(-1);
  }

  function submit() {
    const movie = selected || (!loading && results.length ? results[Math.max(active, 0)] : null);
    if (!movie) {
      setOpen(true);
      return;
    }
    setSelected(movie);
    setQuery(movie.title);
    setOpen(false);
    onChoose(movie);
  }

  const expanded = open && !!query.trim() && !selected;

  return (
    <div className={'picker ' + (compact ? 'picker-compact' : '')}>
      <div className="picker-field">
      <div className="picker-input">
        <Search size={20} aria-hidden="true" />
        <input
          value={query}
          placeholder="Search the catalog"
          aria-label="Search for a movie"
          role="combobox"
          aria-expanded={expanded}
          aria-controls={id}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? id + '-' + active : undefined}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 160)}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(null);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false);
            if (event.key === 'ArrowDown' && results.length) {
              event.preventDefault();
              setOpen(true);
              setActive((index) => Math.min(index + 1, results.length - 1));
            }
            if (event.key === 'ArrowUp' && results.length) {
              event.preventDefault();
              setActive((index) => Math.max(index - 1, 0));
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              if (expanded && results.length) choose(results[Math.max(active, 0)]);
              else submit();
            }
          }}
        />
        {query && (
          <button
            className="clear-button"
            aria-label="Clear search"
            onClick={() => {
              setQuery('');
              setSelected(null);
              setResults([]);
            }}
          >
            <X size={16} />
          </button>
        )}
      </div>
      {expanded && (
        <div className="picker-menu" id={id} role="listbox">
          {loading ? <p className="picker-message">Searching the current catalog…</p> : error ? <p className="picker-message" role="alert">{error}</p> : results.length ? (
            results.map((movie, index) => (
              <button
                key={movie.id}
                role="option"
                id={id + '-' + index}
                aria-selected={active === index}
                className={active === index ? 'highlight' : ''}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(movie)}
              >
                <Poster movie={movie} className="picker-poster" />
                <span className="picker-copy">
                  <strong>{movie.title}</strong>
                  <small>{year(movie)} · {movie.genres[0] || 'Film'} <i>#{movie.id}</i></small>
                </span>
              </button>
            ))
          ) : <p className="picker-message">Movie not found in current catalog. Try another title.</p>}
        </div>
      )}
      </div>
      <button className="button primary" onClick={submit} disabled={!query.trim() || (loading && !selected)}>
        {buttonLabel} <ArrowRight size={18} />
      </button>
    </div>
  );
}
