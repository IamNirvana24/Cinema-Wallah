import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import MovieCard from '../components/MovieCard';
import { Page, SkeletonGrid, State, useRequest, useTitle } from '../components/Shared';
import { languageName, searchMovies } from '../lib/api';

const PAGE_SIZE = 18;
const FILTER_KEYS = ['q', 'genre', 'genres', 'year_min', 'year_max', 'min_rating', 'language', 'min_popularity', 'page'];

export default function Explore() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const selectedGenres = useMemo(() => [...new Set([
    ...params.getAll('genres').flatMap((value) => value.split(',').map((part) => part.trim()).filter(Boolean)),
    ...(params.get('genre') ? [params.get('genre')!] : []),
  ])].sort((a, b) => a.localeCompare(b)), [params]);
  const yearMin = params.get('year_min') || '';
  const yearMax = params.get('year_max') || '';
  const minRating = params.get('min_rating') || '';
  const language = params.get('language') || '';
  const minPopularity = params.get('min_popularity') || '';
  const sort = params.get('sort') || 'popular';
  const page = Math.max(0, Number(params.get('page')) || 0);
  const [draft, setDraft] = useState(query);
  useTitle('Explore');

  useEffect(() => { setDraft(query); }, [query]);

  useEffect(() => {
    if (draft === query) return;
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(params);
      if (draft) next.set('q', draft);
      else next.delete('q');
      next.delete('page');
      setParams(next, { replace: true });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [draft, query, params, setParams]);

  const key = JSON.stringify([query, selectedGenres, yearMin, yearMax, minRating, language, minPopularity, sort, page]);
  const result = useRequest(key, (signal) => searchMovies({
    q: query,
    genres: selectedGenres,
    year_min: yearMin,
    year_max: yearMax,
    min_rating: minRating,
    language,
    min_popularity: minPopularity,
    sort,
    offset: String(page * PAGE_SIZE),
    limit: String(PAGE_SIZE),
  }, signal));
  const metadata = result.data?.filters;
  const genres = metadata?.genres || [];
  const languages = metadata?.languages || [];

  function update(values: Record<string, string | string[]>) {
    const next = new URLSearchParams(params);
    Object.entries(values).forEach(([key, value]) => {
      next.delete(key);
      if (Array.isArray(value)) value.forEach((item) => { if (item) next.append(key, item); });
      else if (value) next.set(key, value);
    });
    if ('genres' in values) next.delete('genre');
    next.delete('page');
    setParams(next);
  }

  function goToPage(nextPage: number) {
    const next = new URLSearchParams(params);
    if (nextPage > 0) next.set('page', String(nextPage));
    else next.delete('page');
    setParams(next);
  }

  function toggleGenre(genre: string) {
    const values = selectedGenres.includes(genre)
      ? selectedGenres.filter((item) => item !== genre)
      : [...selectedGenres, genre];
    update({ genres: values });
  }

  function clearAll() {
    const next = new URLSearchParams(params);
    FILTER_KEYS.forEach((key) => next.delete(key));
    setDraft('');
    setParams(next);
  }

  const hasFilters = Boolean(query || selectedGenres.length || yearMin || yearMax || minRating || language || minPopularity);
  const totalPages = result.data ? Math.ceil(result.data.count / PAGE_SIZE) : 0;
  const activeFilters = [
    ...(query ? [{ label: `Title: ${query}`, clear: () => update({ q: '' }) }] : []),
    ...selectedGenres.map((genre) => ({ label: genre, clear: () => toggleGenre(genre) })),
    ...(yearMin ? [{ label: `From ${yearMin}`, clear: () => update({ year_min: '' }) }] : []),
    ...(yearMax ? [{ label: `Through ${yearMax}`, clear: () => update({ year_max: '' }) }] : []),
    ...(minRating ? [{ label: `${minRating}+ rating`, clear: () => update({ min_rating: '' }) }] : []),
    ...(language ? [{ label: `Language: ${languageName(language)}`, clear: () => update({ language: '' }) }] : []),
    ...(minPopularity ? [{ label: `Popularity ≥ ${minPopularity}`, clear: () => update({ min_popularity: '' }) }] : []),
  ];

  return (
    <Page>
      <header className="page-intro">
        <p className="eyebrow">The cinema index</p>
        <h1>Explore the catalog</h1>
        <p>Combine catalog filters to find the films you’re looking for. Posters load only for the current results.</p>
      </header>
      <div className="explore-layout advanced-explore">
        <aside className="filter-column advanced-filter-column">
          <div className="filter-heading">
            <h2><SlidersHorizontal size={18} /> Filters</h2>
            <button className="clear-filters" type="button" disabled={!hasFilters} onClick={clearAll}>Clear all</button>
          </div>

          <section className="explore-filter-group">
            <h3>Genres <span>{selectedGenres.length || ''}</span></h3>
            <div className="genre-options" role="group" aria-label="Filter by one or more genres">
              {genres.map((genre) => (
                <label key={genre} className={selectedGenres.includes(genre) ? 'genre-option selected' : 'genre-option'}>
                  <input type="checkbox" checked={selectedGenres.includes(genre)} onChange={() => toggleGenre(genre)} />
                  <span>{genre}</span>
                </label>
              ))}
              {!genres.length && <p className="filter-help">Genre filters load with catalog results.</p>}
            </div>
          </section>

          <section className="explore-filter-group">
            <h3>Release year</h3>
            <div className="year-range-controls">
              <label>From<input aria-label="Minimum release year" type="number" inputMode="numeric"
                min={metadata?.year_min ?? undefined} max={metadata?.year_max ?? undefined}
                value={yearMin} placeholder={metadata?.year_min ? String(metadata.year_min) : 'Any'}
                onChange={(event) => update({ year_min: event.target.value })} /></label>
              <label>To<input aria-label="Maximum release year" type="number" inputMode="numeric"
                min={metadata?.year_min ?? undefined} max={metadata?.year_max ?? undefined}
                value={yearMax} placeholder={metadata?.year_max ? String(metadata.year_max) : 'Any'}
                onChange={(event) => update({ year_max: event.target.value })} /></label>
            </div>
            {metadata?.year_min != null && metadata.year_max != null &&
              <p className="filter-help">Catalog range: {metadata.year_min}–{metadata.year_max}</p>}
          </section>

          <section className="explore-filter-group">
            <label className="filter-label" htmlFor="min-rating">Minimum rating</label>
            <div className="number-with-suffix">
              <input id="min-rating" type="number" min="0" max="10" step="0.1" value={minRating}
                placeholder="Any" onChange={(event) => update({ min_rating: event.target.value })} />
              <span>/ 10</span>
            </div>
          </section>

          <section className="explore-filter-group">
            <label className="filter-label" htmlFor="original-language">Original language</label>
            <select id="original-language" value={language} onChange={(event) => update({ language: event.target.value })}>
              <option value="">Any language</option>
              {languages.map((code) => <option key={code} value={code}>{languageName(code)} ({code})</option>)}
            </select>
          </section>

          <section className="explore-filter-group">
            <label className="filter-label" htmlFor="min-popularity">Minimum popularity</label>
            <input id="min-popularity" type="number" min="0" step="1" value={minPopularity}
              placeholder="Any" onChange={(event) => update({ min_popularity: event.target.value })} />
          </section>
        </aside>

        <div className="catalog-column">
          <div className="explore-controls">
            <label className="inline-search">
              <Search size={18} />
              <input aria-label="Filter titles" placeholder="Filter by title" value={draft}
                onChange={(event) => setDraft(event.target.value)} />
            </label>
            <label className="sort-select">
              <SlidersHorizontal size={16} />
              <select aria-label="Sort films" value={sort} onChange={(event) => update({ sort: event.target.value })}>
                <option value="popular">Most popular</option>
                <option value="rating">Highest rated</option>
                <option value="newest">Newest release</option>
                <option value="oldest">Oldest release</option>
                <option value="title">Title A–Z</option>
              </select>
            </label>
          </div>
          <div className="catalog-count-row">
            <div className="catalog-count" aria-live="polite">
              {result.loading ? 'Filtering catalog…' : result.data ? `${result.data.count.toLocaleString()} matching films` : 'Catalog'}
            </div>
            {hasFilters && <button className="clear-filters mobile-clear" type="button" onClick={clearAll}>Clear all filters</button>}
          </div>
          {!!activeFilters.length && (
            <div className="active-filters" aria-label="Active filters">
              {activeFilters.map((filter, index) => (
                <button type="button" className="active-filter-chip" key={filter.label + index} onClick={filter.clear}>
                  {filter.label}<X size={13} />
                </button>
              ))}
            </div>
          )}
          {result.loading ? <SkeletonGrid count={6} /> : result.error ? (
            <State error={result.error} onRetry={result.retry} />
          ) : result.data?.results.length ? (
            <>
              <div className="movie-grid">
                {result.data.results.map((movie) => <MovieCard key={movie.id} movie={movie} />)}
              </div>
              {result.data.count > PAGE_SIZE && (
                <div className="pagination">
                  <button className="button secondary" disabled={!page} onClick={() => goToPage(page > 1 ? page - 1 : 0)}>Previous</button>
                  <span>Page {page + 1} of {totalPages}</span>
                  <button className="button secondary" disabled={(page + 1) * PAGE_SIZE >= result.data.count}
                    onClick={() => goToPage(page + 1)}>Next</button>
                </div>
              )}
            </>
          ) : (
            <State>No films match these filters. Adjust a filter or clear all to browse the catalog.</State>
          )}
        </div>
      </div>
    </Page>
  );
}
