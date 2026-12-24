import { useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useDebounced, type Sort } from '../components/ui';

/** Server-side paging / filtering / sorting state for list pages. Initial filters come from the URL (?q=, ?status= ...). */
export function useList<T = any>(key: string, path: string, initial: Record<string, string> = {}, defaultSort?: Sort) {
  const [sp] = useSearchParams();
  const fromUrl: Record<string, string> = {};
  sp.forEach((v, k) => (fromUrl[k] = v));
  const [filters, setFilters] = useState<Record<string, string>>({ ...initial, ...fromUrl });
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<Sort | undefined>(defaultSort);
  const debounced = useDebounced(filters);
  const params = { ...debounced, page, pageSize: 20, sortBy: sort?.by, sortDir: sort?.dir };
  const query = useQuery({ queryKey: [key, params], queryFn: () => api.get<{ data: T[]; total: number; page: number; pageSize: number }>(`${path}${qs(params)}`), placeholderData: keepPreviousData });
  return {
    ...query, filters, page, sort, params,
    setFilter: (k: string, v: string) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); },
    setPage, setSort: (s: Sort) => { setSort(s); setPage(1); },
  };
}
