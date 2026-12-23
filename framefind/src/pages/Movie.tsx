import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Clock, Languages, Star } from 'lucide-react';
import MovieCard from '../components/MovieCard';
import { Poster } from '../components/MovieCard';
import MovieActions from '../components/MovieActions';
import { Page, SkeletonGrid, State, useRequest, useTitle } from '../components/Shared';
import { getMovie, getRecommendations, languageName, ratingLabel, runtimeLabel, year } from '../lib/api';

export default function MoviePage() {
  const params = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const id = Number(params.id);
  const from = Number(search.get('from'));
  const movieState = useRequest('movie-' + id, (signal) => getMovie(id, signal));
  const similar = useRequest('similar-' + id, async (signal) => {
    const { movie } = await getMovie(id, signal);
    return getRecommendations(movie, signal, 8);
  });
  const context = useRequest('context-' + from + '-' + id, async (signal) => {
    if (!from || from === id) return null;
    const { movie } = await getMovie(from, signal);
    const recs = await getRecommendations(movie, signal, 50);
    return {
      source: recs.query_movie,
      model: recs.model,
      recommendation_mode: recs.recommendation_mode,
      preference_context: recs.preference_context,
      hit: recs.recommendations.find((item) => item.id === id) || null,
    };
  });

  const movie = movieState.data?.movie;
  useTitle(movie?.title || 'Movie details');
  const rating = movie ? ratingLabel(movie) : null;
  const runtime = movie ? runtimeLabel(movie.runtime) : null;
  const language = movie ? languageName(movie.language) : null;

  return (
    <Page>
      {movieState.loading ? (
        <div className="detail-hero"><div className="skeleton-poster tall" /><div className="skeleton-copy" /></div>
      ) : movieState.error || !movie ? (
        <State error={movieState.error || 'Movie not found in the catalog.'} onRetry={movieState.retry} />
      ) : (
        <>
          <article className="detail-hero">
            <Poster movie={movie} className="detail-poster" priority />
            <div className="detail-copy">
              <p className="eyebrow">Movie details</p>
              <h1>{movie.title}</h1>
              <p className="meta-line">{year(movie)}{movie.genres.length ? ' · ' + movie.genres.join(' / ') : ''}</p>
              <ul className="fact-row">
                {rating && <li><Star size={15} fill="currentColor" /> {rating} average rating</li>}
                {runtime && <li><Clock size={15} /> {runtime}</li>}
                {language && <li><Languages size={15} /> {language}</li>}
              </ul>
              <p className="overview">{movie.overview || 'No overview is stored for this title.'}</p>
              {!!movie.keywords?.length && (
                <div className="keyword-row" aria-label="Keywords">
                  {movie.keywords.slice(0, 8).map((keyword) => <span key={keyword}>{keyword}</span>)}
                </div>
              )}
              <div className="detail-actions">
                <button className="button primary" onClick={() => navigate('/recommend?movie=' + movie.id)}>
                  Find similar films
                </button>
                <Link className="button secondary" to="/explore">Back to catalog</Link>
              </div>
              <MovieActions movie={movie} />
            </div>
          </article>

          {from > 0 && from !== id && (
            <section className="explain-panel">
              {context.loading ? <p>Checking why this film was recommended…</p> : context.error ? (
                <State error={context.error} onRetry={context.retry} />
              ) : context.data?.hit ? (
                <>
                  <p className="eyebrow">Why it matched</p>
                  <h2>Recommended from {context.data.source.title}</h2>
                  <p>
                    Cosine similarity is <strong>{context.data.hit.similarity?.toFixed(3)}</strong> on the {context.data.model} model. It compares the full weighted movie feature vectors; the metadata overlaps below are descriptive and do not produce this score.
                    {context.data.recommendation_mode === 'personalized' && context.data.hit.ranking_score != null && (
                      <> The personalized ranking score is <strong>{context.data.hit.ranking_score.toFixed(3)}</strong> and also reflects your saved Likes and Dislikes.</>
                    )}
                  </p>
                  <ExplanationList label="Shared genres" items={context.data.hit.shared_genres || []} empty="No shared genres are recorded for these catalog entries." />
                  <ExplanationList label="Shared keywords" items={context.data.hit.shared_keywords || []} empty="No shared keywords are recorded for these catalog entries." />
                </>
              ) : context.data ? (
                <>
                  <p className="eyebrow">Recommendation context</p>
                  <h2>Opened from {context.data.source.title}</h2>
                  <p>This title was not among the 50 positive-scoring matches returned for the selected film, so this page has no similarity score for it.</p>
                  <Link className="text-link" to={'/recommend?movie=' + context.data.source.id}>Return to those recommendations</Link>
                </>
              ) : null}
            </section>
          )}

          <section className="content-section">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Same engine</p>
                <h2>More like {movie.title}</h2>
              </div>
            </div>
            {similar.loading ? <SkeletonGrid count={4} /> : similar.error ? (
              <State error={similar.error} onRetry={similar.retry} />
            ) : similar.data?.recommendations.length ? (
              <div className="movie-grid">
                {similar.data.recommendations.map((item) => (
                  <MovieCard key={item.id} movie={item} sourceId={movie.id} />
                ))}
              </div>
            ) : (
              <State>No similar films were found for this title.</State>
            )}
          </section>
        </>
      )}
    </Page>
  );
}

function ExplanationList({ label, items, empty }: { label: string; items: string[]; empty: string }) {
  return (
    <div className="explain-list">
      <h3>{label}</h3>
      {items.length ? <p>{items.join(' · ')}</p> : <p className="muted">{empty}</p>}
    </div>
  );
}
