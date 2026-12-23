import { BrowserRouter, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import About from './pages/About';
import Explore from './pages/Explore';
import Home from './pages/Home';
import MoviePage from './pages/Movie';
import NotFound from './pages/NotFound';
import Recommend from './pages/Recommend';
import Collections from './pages/Collections';
import { LibraryProvider } from './components/LibraryContext';

export default function App() {
  return (
    <BrowserRouter>
      <LibraryProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="recommend" element={<Recommend />} />
            <Route path="explore" element={<Explore />} />
            <Route path="collections" element={<Collections />} />
            <Route path="movie/:id" element={<MoviePage />} />
            <Route path="about" element={<About />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </LibraryProvider>
    </BrowserRouter>
  );
}
