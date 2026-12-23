export interface Movie {
  id: number;
  title: string;
  release_date: string | null;
  vote_average: number | null;
  genres: string[];
  overview: string;
  keywords?: string[];
  runtime: number | null;
  language: string | null;
  popularity: number;
  poster_url: string | null;
  similarity?: number;
  ranking_score?: number;
  recommendation_mode?: RecommendationMode;
  preference_positive_similarity?: number | null;
  preference_negative_similarity?: number | null;
  shared_genres?: string[];
  shared_keywords?: string[];
}

export interface SearchResponse {
  results: Movie[];
  count: number;
  genres: string[];
  filters?: {
    genres: string[];
    languages: string[];
    year_min: number | null;
    year_max: number | null;
  };
}

export interface RecommendationResponse {
  query_movie: Movie;
  model: string;
  count: number;
  recommendations: Movie[];
  recommendation_mode: RecommendationMode;
  preference_context: PreferenceContext;
}

export type RecommendationMode = 'content_based' | 'personalized';

export interface PreferenceContext {
  liked_count: number;
  disliked_count: number;
  positive_profile_count: number;
  negative_profile_count: number;
}

export type MoviePreference = 'like' | 'dislike';

export interface LibraryItem {
  movie: Movie;
  watchlist: boolean;
  watched: boolean;
  favorite: boolean;
  preference: MoviePreference | null;
  updated_at: string;
}

export interface CustomCollection {
  collection_id: number;
  owner_id?: string;
  name: string;
  created_at: string;
  updated_at: string;
  movie_count?: number;
  movie_ids?: number[];
  movies?: Movie[];
}
