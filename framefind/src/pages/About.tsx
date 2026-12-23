import { Link } from 'react-router-dom';
import { Page, useTitle } from '../components/Shared';

const weights = [
  { field: 'Overview', weight: 0.45, note: 'Plot text, the largest share of the vector' },
  { field: 'Keywords', weight: 0.2, note: 'Subject tags from the catalog' },
  { field: 'Genres', weight: 0.2, note: 'Genre labels attached to the film' },
  { field: 'Cast', weight: 0.1, note: 'First five billed cast members' },
  { field: 'Director', weight: 0.05, note: 'The credited director' },
];

const comparisons = [
  ['Weighted hybrid', '0.984', '0.0357', '1.00', '0.2881', '0.2201'],
  ['TF-IDF + genres', '1.000', '0.0362', '1.00', '0.3172', '0.0962'],
  ['Count trigrams', '0.777', '0.0224', '0.98', '0.2818', '0.5468'],
  ['Count unigrams', '0.739', '0.0218', '0.98', '0.2885', '0.6072'],
  ['TF-IDF', '0.572', '0.0177', '0.97', '0.3268', '0.7147'],
];

export default function About() {
  useTitle('About the model');
  return (
    <Page>
      <header className="page-intro about-intro">
        <p className="eyebrow">About the model</p>
        <h1>A content-based engine, not a black box.</h1>
        <p>
          Cinema Wallah serves the saved Weighted Hybrid content model trained from TMDB 5000 movie metadata.
          The model is not retrained from activity in this app. At recommendation time, explicit Likes and Dislikes can separately influence candidate ranking; watch history is not used.
        </p>
      </header>

      <div className="about-layout">
        <article className="about-copy">
          <section>
            <h2>What the model reads</h2>
            <p>
              Each film becomes a document. Structured fields are parsed from the catalog: genres, keywords, the first five cast names, and the director.
              Names are lowercased and internal spaces are joined with underscores so “Sam Worthington” stays one token. That text is combined with the overview.
            </p>
          </section>
          <section>
            <h2>How a recommendation is made</h2>
            <ol className="pipeline">
              <li>
                <span>01</span>
                <div>
                  <h3>Preprocess</h3>
                  <p>Keep the catalog row, parse metadata, and build one document per film from overview, genres, keywords, cast, and director.</p>
                </div>
              </li>
              <li>
                <span>02</span>
                <div>
                  <h3>Vectorize</h3>
                  <p>The selected model is a weighted hybrid of sparse field vectors. The notebook also compared count unigrams, count trigrams, TF-IDF, and TF-IDF with genres.</p>
                </div>
              </li>
              <li>
                <span>03</span>
                <div>
                  <h3>Compare and rank</h3>
                  <p>The API preserves cosine similarity to the selected film as the content score. When usable Likes or Dislikes exist, it separately ranks candidates using similarity to the normalized preference profiles. The selected film and explicitly Disliked films are excluded; ties break by movie ID.</p>
                </div>
              </li>
            </ol>
          </section>
          <section>
            <h2>Content similarity and personal ranking</h2>
            <p>
              Content cosine compares the selected film's saved feature vector with each candidate. A personalized ranking adds affinity to an average profile of Liked movie vectors and subtracts affinity to an average profile of Disliked movie vectors. The current starting weights are 0.25 for positive affinity and 0.15 for negative affinity; they are practical defaults, not empirically optimized values. If there is no usable preference profile, the original content-based order is used. Favorites, Watchlist, and Watched status do not affect ranking.
            </p>
          </section>
          <section>
            <h2>Why this configuration</h2>
            <p>
              The notebook scored candidates with 70% proxy precision, 20% genre diversity, and 10% catalog coverage. The weighted hybrid won that score.
              On the sample, genre overlap of at least one third stood in for relevance because the dataset has no user ratings of recommendations.
            </p>
            <div className="table-wrap">
              <table>
                <caption>Offline evaluation on 100 fixed sample queries. Precision uses genre overlap as a proxy, so genre-aware models are favored.</caption>
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Precision@10</th>
                    <th>Recall@10</th>
                    <th>Hit@10</th>
                    <th>Coverage</th>
                    <th>Genre diversity</th>
                  </tr>
                </thead>
                <tbody>
                  {comparisons.map((row) => (
                    <tr key={row[0]}>
                      {row.map((cell) => <td key={cell}>{cell}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              On the full catalog, the same hybrid reached precision 0.985, recall 0.0114, hit rate 1.000, coverage 0.1732, and genre diversity 0.2332 across 100 queries.
              Those figures describe the notebook’s proxy, not a live user study.
            </p>
          </section>
          <section>
            <h2>Limits worth keeping in view</h2>
            <p>
              Genre is both an input and the offline evaluation proxy. Those notebook metrics do not measure personalized ranking quality or user satisfaction; saved Likes and Dislikes are preference signals, not a held-out evaluation set.
              Budgets and revenues of zero were treated as missing in the analysis and kept out of the recommender features. The catalog is a historical snapshot; a new one has to be refit.
            </p>
            <Link className="button primary" to="/recommend">Try a recommendation</Link>
          </section>
        </article>
        <aside className="weight-card">
          <p className="eyebrow">Feature weights</p>
          <h2>Weighted hybrid</h2>
          <p>Saved in the model configuration and applied to every recommendation.</p>
          <ul>
            {weights.map((item) => (
              <li key={item.field}>
                <div>
                  <strong>{item.field}</strong>
                  <span>{item.weight.toFixed(2)}</span>
                </div>
                <div className="score-track" aria-hidden="true">
                  <span style={{ width: (item.weight * 100) + '%' }} />
                </div>
                <small>{item.note}</small>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </Page>
  );
}
