import { Box, Pager, Loading, ErrorState, label } from '../components/ui';
import { useList } from '../lib/useList';
import { Timeline } from './AssetDetail';

const ACTIONS = ['ASSET_CREATED', 'ASSET_UPDATED', 'ASSIGNED', 'RETURNED', 'REASSIGNED', 'SENT_FOR_REPAIR', 'REPAIR_COMPLETED', 'MARKED_DAMAGED', 'MARKED_LOST', 'RETIRED', 'DISPOSED'];

export default function History() {
  const list = useList('history', '/history');
  return (
    <>
      <div className="page-head"><h1>Asset history</h1></div>
      <p className="muted small">Every transaction ever made. Entries are permanent: they cannot be edited or deleted, even after an employee leaves.</p>
      <Box className="flush">
        <div style={{ padding: 12 }} className="filters">
          <input className="grow" placeholder="Search Asset ID, employee, remarks…" value={list.filters.q ?? ''} onChange={(e) => list.setFilter('q', e.target.value)} />
          <select value={list.filters.action ?? ''} onChange={(e) => list.setFilter('action', e.target.value)}><option value="">All actions</option>{ACTIONS.map((a) => <option key={a} value={a}>{label(a)}</option>)}</select>
          <label className="small">From<input type="date" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></label>
          <label className="small">To<input type="date" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></label>
        </div>
        <div style={{ padding: '0 12px' }}>
          {list.isLoading ? <Loading /> : list.error ? <ErrorState error={list.error} /> : <Timeline logs={list.data?.data ?? []} />}
        </div>
        {list.data && <Pager page={list.page} pageSize={list.data.pageSize} total={list.data.total} onPage={list.setPage} />}
      </Box>
    </>
  );
}
