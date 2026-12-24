import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { api, qs } from '../api';

export const Box = ({ color = '', className = '', children }: { color?: string; className?: string; children: ReactNode }) => (
  <div className={`box ${color} ${className}`}>{children}</div>
);

const COLORS: Record<string, string> = {
  AVAILABLE: 'green', ASSIGNED: 'blue', UNDER_REPAIR: 'orange', DAMAGED: 'red', LOST: 'purple', RETIRED: '', DISPOSED: '',
  ACTIVE: 'green', INACTIVE: '', RESIGNED: 'orange', TERMINATED: 'red',
  PENDING: 'orange', PARTIALLY_CLEARED: 'blue', FULLY_CLEARED: 'green',
  IN_PROGRESS: 'orange', COMPLETED: 'green', RETURNED: 'green',
  NEW: 'blue', GOOD: 'green', FAIR: 'orange',
};
export const label = (s?: string | null) => (s ? s.replace(/_/g, ' ').toLowerCase().replace(/^\w|\s\w/g, (c) => c.toUpperCase()) : '');
export const Badge = ({ value }: { value: string }) => <span className={`badge ${COLORS[value] ?? ''}`}>{label(value)}</span>;

export const Loading = () => (
  <div>{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ width: `${95 - i * 12}%` }} />)}</div>
);
export const Empty = ({ text = 'Nothing to show yet' }: { text?: string }) => <div className="state">{text}</div>;
export const ErrorState = ({ error }: { error: unknown }) => (
  <div className="box red alert">{(error as Error)?.message ?? 'Something went wrong'}</div>
);

export function Modal({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  return (
    <div className="overlay">
      <div className={`box modal ${wide ? 'wide' : ''}`}>
        <div className="modal-head">
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button className="btn icon" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Confirm({ title, text, confirmText = 'Confirm', danger, busy, onYes, onClose }: { title: string; text: ReactNode; confirmText?: string; danger?: boolean; busy?: boolean; onYes: () => void; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className={`box ${danger ? 'red' : 'orange'} alert`}>{text}</div>
      <div className="modal-foot">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={busy} onClick={onYes}>{busy ? 'Working…' : confirmText}</button>
      </div>
    </Modal>
  );
}

export const Field = ({ label: l, error, children }: { label: string; error?: string; children: ReactNode }) => (
  <div className="field"><label>{l}</label>{children}{error && <div className="err">{error}</div>}</div>
);

export interface Col<T> { key: string; label: string; sortable?: boolean; render?: (row: T) => ReactNode; className?: string }
export interface Sort { by: string; dir: 'asc' | 'desc' }

export function Table<T extends { id?: number }>({ cols, rows, sort, onSort, onRow, loading, error, emptyText }: {
  cols: Col<T>[]; rows?: T[]; sort?: Sort; onSort?: (s: Sort) => void; onRow?: (r: T) => void; loading?: boolean; error?: unknown; emptyText?: string;
}) {
  if (error) return <ErrorState error={error} />;
  if (loading) return <Loading />;
  if (!rows?.length) return <Empty text={emptyText} />;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>
          {cols.map((c) => (
            <th key={c.key} className={c.sortable ? 'sortable' : ''} onClick={() => c.sortable && onSort?.({ by: c.key, dir: sort?.by === c.key && sort.dir === 'asc' ? 'desc' : 'asc' })}>
              {c.label}{sort?.by === c.key && (sort.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
            </th>
          ))}
        </tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id ?? i} className={onRow ? 'clickable' : ''} onClick={() => onRow?.(r)}>
              {cols.map((c) => <td key={c.key} className={c.className}>{c.render ? c.render(r) : String((r as any)[c.key] ?? '')}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pager">
      <span className="muted small">{total} record{total === 1 ? '' : 's'}</span>
      <div className="btns">
        <button className="btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>Prev</button>
        <span className="small">Page {page} of {pages}</span>
        <button className="btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

/** Debounced value, for search boxes. */
export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

// ---------------- pickers (search-as-you-type) ----------------
interface PickerProps<T> { value: T | null; onPick: (v: T | null) => void; placeholder?: string }

function usePicker<T>(path: string, params: Record<string, unknown>) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const q = useDebounced(text);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const query = useQuery({ queryKey: [path, q, params], queryFn: () => api.get<T[]>(`${path}${qs({ ...params, q })}`), enabled: open });
  return { text, setText, open, setOpen, ref, items: query.data ?? [], loading: query.isFetching };
}

export function EmployeePicker({ value, onPick, activeOnly, placeholder }: PickerProps<any> & { activeOnly?: boolean }) {
  const p = usePicker<any>('/employees/lookup', { active: activeOnly ? 1 : undefined });
  if (value) return (
    <div className="chips"><span className="chip">{value.name} · {value.empCode}<button type="button" onClick={() => onPick(null)}>×</button></span></div>
  );
  return (
    <div className="picker" ref={p.ref}>
      <input value={p.text} placeholder={placeholder ?? 'Search employee by name or ID…'} onFocus={() => p.setOpen(true)} onChange={(e) => { p.setText(e.target.value); p.setOpen(true); }} />
      {p.open && (
        <div className="box list">
          {!p.items.length && <div className="state">{p.loading ? 'Searching…' : 'No employees found'}</div>}
          {p.items.map((e) => (
            <div key={e.id} className="opt" onClick={() => { onPick(e); p.setOpen(false); p.setText(''); }}>
              <b>{e.name}</b> <span className="muted">{e.empCode} · {e.department?.name}</span> {e.status !== 'ACTIVE' && <Badge value={e.status} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AssetPicker({ value, onPick, status, placeholder, exclude = [] }: PickerProps<any> & { status?: string; exclude?: number[] }) {
  const p = usePicker<any>('/assets/lookup', { status });
  if (value) return (
    <div className="chips"><span className="chip">{value.assetCode} · {value.name}<button type="button" onClick={() => onPick(null)}>×</button></span></div>
  );
  return (
    <div className="picker" ref={p.ref}>
      <input value={p.text} placeholder={placeholder ?? 'Search Asset ID, serial number or name…'} onFocus={() => p.setOpen(true)} onChange={(e) => { p.setText(e.target.value); p.setOpen(true); }} />
      {p.open && (
        <div className="box list">
          {!p.items.length && <div className="state">{p.loading ? 'Searching…' : 'No assets found'}</div>}
          {p.items.filter((a) => !exclude.includes(a.id)).map((a) => (
            <div key={a.id} className="opt" onClick={() => { onPick(a); p.setOpen(false); p.setText(''); }}>
              <b className="mono">{a.assetCode}</b> {a.name} <span className="muted">{a.serialNumber ?? ''}</span> <Badge value={a.status} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export const today = () => new Date().toISOString().slice(0, 10);
