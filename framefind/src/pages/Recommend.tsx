import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Star } from 'lucide-react';
import SearchPicker from '../components/SearchPicker';
import { Poster, moviePath } from '../components/MovieCard';
import { Page, State, useRequest, useTitle } from '../components/Shared';
import { getMovie, getRecommendations, ratingLabel, year } from '../lib/api';
import type { Movie } from '../types';

const starters = [
  { id: 19995, title: 'Avatar' },
  { id: 155, title: 'The Dark Knight' },
  { id: 27205, title: 'Inception' },
];

export default function Recommend() {
  const [params] = useSearchParams();
  const id = Number(params.get('movie'));
  const navigate = useNavigate();
  useTitle('Recommend');
  const result = useRequest('recommend-' + id, async (signal) => {
    if (!id) return null;
    const { movie } = await getMovie(id, signal);
    return getRecommendations(movie, signal, 12);
  });

  function choose(movie: Movie) {
    navigate('/recommend?movie=' + movie.id);
  }

  const data = result.data;
  const topScore = data?.recommendations[0]?.ranking_score ?? data?.recommendations[0]?.similarity ?? 0;

  return (
    <Page>
      <header className="page-intro recommend-intro">
        <p className="eyebrow">Movie recommender</p>
        <h1>Find films with a similar story</h1>
        <p>Search the catalog, select one title, then request the closest matches. Rankings use cosine similarity on the weighted hybrid model.</p>
      </header>
      <div className="search-panel">
        <SearchPicker onChoose={choose} buttonLabel="Recommend similar films" />
      </div>

      {!id ? (
        <div className="empty-stage">
          <State>Select a title to see its closest films.</State>
          <div className="starter-row">
            <span>Or start from a known film</span>
            {starters.map((movie) => (
              <button key={movie.id} className="button secondary" onClick={() => navigate('/recommend?movie=' + movie.id)}>
                {movie.title}
              </button>
            ))}
          </div>
        </div>
      ) : result.loading ? (
        <div className="rank-list" aria-hidden="true">
          {Array.from({ length: 4 }, (_, index) => <div className="skeleton-row" key={index} />)}
        </div>
      ) : result.error ? (
        <State error={result.error} onRetry={result.retry} />
      ) : data && (
        <div className="match-layout">
          <aside className="selected-film">
            <Poster movie={data.query_movie} />
            <div>
              <p className="eyebrow">Selected film</p>
              <h2>{data.query_movie.title}</h2>
              <p className="meta-line">
                {year(data.query_movie)}
                {data.query_movie.genres.length ? ' · ' + data.query_movie.genres.join(' / ') : ''}
              </p>
              <p className="overview">{data.query_movie.overview || 'No overview is stored for this title.'}</p>
              <Link className="text-link" to={'/movie/' + data.query_movie.id}>View full details</Link>
            </div>
          </aside>
          <section className="rank-panel">
            <div className="section-heading">
              <div>
                <p className="eyebrow">{data.recommendation_mode === 'personalized' ? 'Personalized ranking' : 'Ranked by content similarity'}</p>
                <h2>Closest to {data.query_movie.title}</h2>
              </div>
            </div>
            <p className="section-description">
              {data.recommendation_mode === 'personalized'
                ? `Your saved likes and dislikes help rank these matches. Content cosine similarity is still shown separately.`
                : 'Ranked by content similarity to the selected movie. Save likes or dislikes on movies to personalize future rankings.'}
            </p>
            {data.recommendation_mode === 'content_based' && (
              <p className="preference-note" role="status">
                {data.preference_context.liked_count + data.preference_context.disliked_count === 0
                  ? 'No Like or Dislike history yet. These results use content similarity; use the preference buttons on movies to personalize future recommendations.'
                  : 'No usable preference profile is available for this selection, so the ranking uses content similarity.'}
              </p>
            )}
            {data.recommendations.length ? (
              <ol className="rank-list">
                {data.recommendations.map((movie, index) => (
                  <RankRow key={movie.id} movie={movie} index={index} sourceId={data.query_movie.id} topScore={topScore} personalized={data.recommendation_mode === 'personalized'} />
                ))}
              </ol>
            ) : (
              <State>No similar films were found for this title.</State>
            )}
          </section>
        </div>
      )}
    </Page>
  );
}

function RankRow({ movie, index, sourceId, topScore, personalized }: { movie: Movie; index: number; sourceId: number; topScore: number; personalized: boolean }) {
  const rating = ratingLabel(movie);
  const score = movie.ranking_score ?? movie.similarity ?? 0;
  const width = topScore > 0 ? Math.max(8, (score / topScore) * 100) : 0;
  const shared = movie.shared_genres?.slice(0, 3) || [];
  return (
    <li className="rank-row">
      <span className="rank-index">{String(index + 1).padStart(2, '0')}</span>
      <Link to={moviePath(movie, sourceId)} className="rank-poster-link" aria-label={'View details for ' + movie.title}>
        <Poster movie={movie} />
      </Link>
      <div className="rank-copy">
        <h3><Link to={moviePath(movie, sourceId)}>{movie.title}</Link></h3>
        <p>{year(movie)} · {movie.genres.slice(0, 3).join(' / ') || 'Uncategorised'}</p>
        {shared.length > 0 && <p className="shared">Shares {shared.join(', ')}</p>}
        {(movie.similarity != null || movie.ranking_score != null) && (
          <div className="score-line">
            <div className="score-track" aria-hidden="true"><span style={{ width: width + '%' }} /></div>
            <strong>{score.toFixed(3)}</strong>
            <span>{personalized ? 'rank score' : 'cosine'}</span>
          </div>
        )}
        {personalized && movie.similarity != null && <p className="content-similarity">Selected-movie cosine: {movie.similarity.toFixed(3)}</p>}
      </div>
      <div className="rank-side">
        {rating && <span className="rating plain"><Star size={13} fill="currentColor" /> {rating}</span>}
        <Link className="button secondary" to={moviePath(movie, sourceId)}>View details</Link>
      </div>
    </li>
  );
}
