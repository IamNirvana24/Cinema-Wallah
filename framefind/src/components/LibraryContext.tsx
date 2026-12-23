import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { getCollections, getLibrary, updateLibraryMovie } from '../lib/api';
import type { CustomCollection, LibraryItem, MoviePreference } from '../types';

type LibraryPatch = Partial<Pick<LibraryItem, 'watchlist' | 'watched' | 'favorite'>> & { preference?: MoviePreference | null };

interface LibraryContextValue {
  items: Record<number, LibraryItem>;
  collections: CustomCollection[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  setStatus: (id: number, patch: LibraryPatch) => Promise<void>;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Record<number, LibraryItem>>({});
  const [collections, setCollections] = useState<CustomCollection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [library, custom] = await Promise.all([getLibrary(), getCollections()]);
    setItems(Object.fromEntries(library.items.map((item) => [item.movie.id, item])));
    setCollections(custom.collections);
    setError(null);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([getLibrary(), getCollections()])
      .then(([library, custom]) => {
        if (!active) return;
        setItems(Object.fromEntries(library.items.map((item) => [item.movie.id, item])));
        setCollections(custom.collections);
      })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load your library.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const setStatus = useCallback(async (id: number, patch: LibraryPatch) => {
    const result = await updateLibraryMovie(id, patch);
    setItems((current) => {
      const item = result.item;
      if (!item.watchlist && !item.watched && !item.favorite && !item.preference) {
        const next = { ...current };
        delete next[id];
        return next;
      }
      return { ...current, [id]: item };
    });
  }, []);

  const value = useMemo(() => ({ items, collections, loading, error, refresh, setStatus }),
    [items, collections, loading, error, refresh, setStatus]);
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary() {
  const context = useContext(LibraryContext);
  if (!context) throw new Error('useLibrary must be used inside LibraryProvider.');
  return context;
}
