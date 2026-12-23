import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import SearchPicker from '../components/SearchPicker';
import MovieCard from '../components/MovieCard';
import { GenreBar, Page, SectionHeading, SkeletonGrid, State, useRequest, useTitle } from '../components/Shared';
import { getMovie, getRecommendations, searchMovies } from '../lib/api';
import type { Movie } from '../types';

const commonGenres = ['Action', 'Science Fiction', 'Drama', 'Comedy', 'Thriller', 'Romance', 'Adventure'];
const SEED_ID = 157336;

export default function Home() {
  const navigate = useNavigate();
  const [genre, setGenre] = useState('');
  useTitle('Home');
  const featured = useRequest('featured-' + genre, (signal) =>
    searchMovies({ featured: '1', limit: '8', genre, sort: 'popular' }, signal));
  const picks = useRequest('seed-picks', async (signal) => {
    const { movie } = await getMovie(SEED_ID, signal);
    return getRecommendations(movie, signal, 10);
  });

  function choose(movie: Movie) {
    navigate('/recommend?movie=' + movie.id);
  }

  return (
    <Page>
      <section className="hero">
        <div className="hero-image" role="img" aria-label="Still from Interstellar" />
        <div className="hero-content">
          <p className="hero-kicker">Cinema discovery</p>
          <h1>Find Your Next <em>Favourite Movie</em></h1>
          <p className="hero-copy">
            Search the TMDB 5000 catalog and get similar films from a content-based model.
            It reads overviews, genres, keywords, cast, and directors with traditional NLP, then ranks matches by cosine similarity.
          </p>
          <SearchPicker onChoose={choose} />
        </div>
        <Link className="hero-credit" to={'/movie/' + SEED_ID}>
          <span>Featured film</span>
          <b>Interstellar <ArrowUpRight size={16} /></b>
        </Link>
      </section>

      <section className="filter-section">
        <div className="filter-label">Browse by genre</div>
        <GenreBar genres={commonGenres} selected={genre} onChange={setGenre} />
      </section>

      <section className="content-section">
        <SectionHeading
          eyebrow="Catalog spotlight"
          title={genre ? genre + ' on the marquee' : 'On the marquee'}
          link={'/explore' + (genre ? '?genre=' + encodeURIComponent(genre) : '')}
          label="Explore catalog"
        />
        {featured.loading ? <SkeletonGrid count={4} /> : featured.error ? (
          <State error={featured.error} onRetry={featured.retry} />
        ) : featured.data?.results.length ? (
          <div className="movie-grid marquee-grid">
            {featured.data.results.map((movie) => <MovieCard key={movie.id} movie={movie} />)}
          </div>
        ) : (
          <State>
            No locally featured posters in this genre.{' '}
            <Link to={'/explore?genre=' + encodeURIComponent(genre)}>Browse the full catalog</Link>
          </State>
        )}
      </section>

      <section className="content-section seed-section">
        <SectionHeading
          eyebrow={picks.data?.recommendation_mode === 'personalized' ? 'Personalized recommendations' : 'Content recommendations'}
          title="If you start with Interstellar"
          link={'/recommend?movie=' + SEED_ID}
          label="Open this match"
        />
        <p className="section-description">
          {picks.data?.recommendation_mode === 'personalized'
            ? 'These rankings combine Interstellar’s content similarity with your saved Likes and Dislikes.'
            : 'These are content-similar films. Add Likes or Dislikes on movies to personalize future recommendations.'}
        </p>
        {picks.loading ? <SkeletonGrid /> : picks.error ? (
          <State error={picks.error} onRetry={picks.retry} />
        ) : picks.data?.recommendations.length ? (
          <div className="rail" tabIndex={0} aria-label="Films similar to Interstellar">
            {picks.data.recommendations.map((movie) => (
              <MovieCard key={movie.id} movie={movie} sourceId={SEED_ID} />
            ))}
          </div>
        ) : (
          <State>No similar films were found for Interstellar.</State>
        )}
      </section>
    </Page>
  );
}
