import { Link } from 'react-router-dom';
import { Page, useTitle } from '../components/Shared';

export default function NotFound() {
  useTitle('Page not found');
  return (
    <Page>
      <div className="page-intro">
        <p className="eyebrow">404</p>
        <h1>That page is not in the catalog.</h1>
        <p>The address does not match a Cinema Wallah screen.</p>
        <Link className="button primary" to="/">Return home</Link>
      </div>
    </Page>
  );
}
