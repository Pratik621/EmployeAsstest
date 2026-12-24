import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, qs } from '../api';
import { Box, Table, label } from '../components/ui';
import { STATUSES } from './Assets';

export default function Stock() {
  const [f, setF] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.get('/categories') });
  const deps = useQuery({ queryKey: ['departments'], queryFn: () => api.get('/departments') });
  const brands = useQuery({ queryKey: ['brands'], queryFn: () => api.get('/stock/brands') });
  const summary = useQuery({ queryKey: ['stock-summary', f], queryFn: () => api.get(`/stock/summary${qs(f)}`) });
  const rows = useQuery({ queryKey: ['stock-cat', f], queryFn: () => api.get(`/stock/by-category${qs(f)}`) });
  const s = summary.data;
  const tiles: [string, number | undefined, string][] = [['Total', s?.total, ''], ['Assigned', s?.assigned, ''], ['Available', s?.available, 'green'], ['Under repair', s?.repair, 'orange'], ['Damaged', s?.damaged, 'red'], ['Lost', s?.lost, 'purple']];
  return (
    <>
      <div className="page-head"><h1>Stock inventory</h1></div>
      <p className="muted small">Counted live from individual asset records. Archived assets are excluded.</p>
      <div className="stats">
        {tiles.map(([l, n, c]) => <Box key={l} color={c} className="stat"><div className="num">{n ?? '…'}</div><div className="lbl">{l}</div></Box>)}
      </div>
      <Box className="flush">
        <div style={{ padding: 12 }} className="filters">
          <select value={f.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value)}><option value="">All categories</option>{cats.data?.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select value={f.brand ?? ''} onChange={(e) => set('brand', e.target.value)}><option value="">All brands</option>{brands.data?.map((b: string) => <option key={b}>{b}</option>)}</select>
          <select value={f.status ?? ''} onChange={(e) => set('status', e.target.value)}><option value="">All statuses</option>{STATUSES.map((x) => <option key={x} value={x}>{label(x)}</option>)}</select>
          <select value={f.departmentId ?? ''} onChange={(e) => set('departmentId', e.target.value)}><option value="">All departments (holder)</option>{deps.data?.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <label className="small">Purchased from<input type="date" value={f.purchaseFrom ?? ''} onChange={(e) => set('purchaseFrom', e.target.value)} /></label>
          <label className="small">to<input type="date" value={f.purchaseTo ?? ''} onChange={(e) => set('purchaseTo', e.target.value)} /></label>
          <button className="btn" onClick={() => setF({})}>Clear</button>
        </div>
        <Table rows={rows.data?.map((r: any) => ({ ...r, id: r.categoryId }))} loading={rows.isLoading} error={rows.error} emptyText="No assets match these filters" cols={[
          { key: 'category', label: 'Category', render: (r: any) => <Link to={`/assets?categoryId=${r.categoryId}`}><b>{r.category}</b></Link> },
          { key: 'total', label: 'Total' },
          { key: 'assigned', label: 'Assigned' },
          { key: 'available', label: 'Available', render: (r: any) => <b style={{ color: r.available ? 'var(--green)' : undefined }}>{r.available}</b> },
          { key: 'repair', label: 'Repair' },
          { key: 'damaged', label: 'Damaged' },
          { key: 'lost', label: 'Lost' },
          { key: 'retired', label: 'Retired' },
        ]} />
      </Box>
    </>
  );
}
