import type { CustomCollection, LibraryItem, Movie, MoviePreference, RecommendationResponse, SearchResponse } from '../types';

const base = import.meta.env.VITE_API_BASE || '/api';

export function posterSource(posterUrl: string | null) {
  if (!posterUrl) return null;
  if (/^https?:\/\//i.test(posterUrl)) return posterUrl;
  // Poster URLs are rooted on the Flask origin when VITE_API_BASE is set to a
  // separate API host. With the default same-origin setup, Vite handles /api.
  if (/^https?:\/\//i.test(base)) return new URL(posterUrl, new URL(base).origin).toString();
  return posterUrl;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(base + path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The movie service is unavailable.');
  return data as T;
}

export function searchMovies(params: Record<string, string | string[]>, signal?: AbortSignal) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (Array.isArray(value)) value.forEach((item) => query.append(key, item));
    else query.set(key, value);
  });
  return request<SearchResponse>('/movies/search?' + query, { signal });
}

export function getMovie(id: number, signal?: AbortSignal) {
  return request<{ movie: Movie }>('/movies/' + id, { signal });
}

export function getRecommendations(movie: Movie, signal?: AbortSignal, topN = 12) {
  return request<RecommendationResponse>('/recommend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: movie.title, movie_id: movie.id, top_n: topN }),
    signal,
  });
}

export function getLibrary(signal?: AbortSignal) {
  return request<{ items: LibraryItem[] }>('/library', { signal });
}

export function updateLibraryMovie(id: number, changes: Partial<Pick<LibraryItem, 'watchlist' | 'watched' | 'favorite'>> & { preference?: MoviePreference | null }) {
  return request<{ item: LibraryItem }>('/library/movies/' + id, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes),
  });
}

export function getCollections(signal?: AbortSignal) {
  return request<{ collections: CustomCollection[] }>('/collections', { signal });
}

export function getCollection(id: number, signal?: AbortSignal) {
  return request<{ collection: CustomCollection }>('/collections/' + id, { signal });
}

export function createCollection(name: string) {
  return request<{ collection: CustomCollection }>('/collections', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
  });
}

export function renameCollection(id: number, name: string) {
  return request<{ collection: CustomCollection }>('/collections/' + id, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
  });
}

export function deleteCollection(id: number) {
  return request<{ deleted: boolean }>('/collections/' + id, { method: 'DELETE' });
}

export function addMovieToCollection(collectionId: number, movieId: number) {
  return request<{ added: boolean }>(`/collections/${collectionId}/movies/${movieId}`, { method: 'PUT' });
}

export function removeMovieFromCollection(collectionId: number, movieId: number) {
  return request<{ removed: boolean }>(`/collections/${collectionId}/movies/${movieId}`, { method: 'DELETE' });
}

export function year(movie: Movie) {
  return movie.release_date?.slice(0, 4) || 'Year unknown';
}

const languages: Record<string, string> = {
  en: 'English', fr: 'French', es: 'Spanish', de: 'German', it: 'Italian',
  ja: 'Japanese', ko: 'Korean', zh: 'Chinese', hi: 'Hindi', pt: 'Portuguese',
  ru: 'Russian', cn: 'Chinese',
};

export function languageName(code: string | null) {
  if (!code) return null;
  return languages[code] || code.toUpperCase();
}

export function runtimeLabel(minutes: number | null) {
  if (!minutes) return null;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}h ${rest}m` : `${rest}m`;
}

export function ratingLabel(movie: Movie) {
  return movie.vote_average != null && movie.vote_average > 0 ? movie.vote_average.toFixed(1) : null;
}
