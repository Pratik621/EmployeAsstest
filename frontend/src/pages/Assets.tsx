import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Download, FileUp, Plus, Printer } from 'lucide-react';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { Badge, Box, Field, Modal, Pager, Table, label } from '../components/ui';
import { useList } from '../lib/useList';
import { fmtDate } from '../lib/settings';

export const STATUSES = ['AVAILABLE', 'ASSIGNED', 'UNDER_REPAIR', 'DAMAGED', 'LOST', 'RETIRED', 'DISPOSED'];
export const CONDITIONS = ['NEW', 'GOOD', 'FAIR', 'DAMAGED'];

const schema = z.object({
  name: z.string().min(2, 'Enter a name'),
  categoryId: z.coerce.number({ invalid_type_error: 'Choose a category' }).int().positive('Choose a category'),
  brand: z.string().optional(), model: z.string().optional(), serialNumber: z.string().optional(),
  purchaseDate: z.string().optional(), purchaseCost: z.string().optional(), warrantyExpiry: z.string().optional(),
  vendor: z.string().optional(), description: z.string().optional(),
  condition: z.enum(['NEW', 'GOOD', 'FAIR', 'DAMAGED']),
});
type Form = z.infer<typeof schema>;

export function AssetForm({ asset, onClose }: { asset?: any; onClose: () => void }) {
  const qc = useQueryClient();
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.get('/categories') });
  const [file, setFile] = useState<File | null>(null);
  const { register, handleSubmit, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: asset
      ? { ...asset, brand: asset.brand ?? '', model: asset.model ?? '', serialNumber: asset.serialNumber ?? '', vendor: asset.vendor ?? '', description: asset.description ?? '', purchaseCost: asset.purchaseCost ?? '', purchaseDate: asset.purchaseDate?.slice(0, 10) ?? '', warrantyExpiry: asset.warrantyExpiry?.slice(0, 10) ?? '' }
      : { condition: 'NEW' },
  });
  const save = useMutation({
    mutationFn: async (v: Form) => {
      const saved = asset ? await api.put(`/assets/${asset.id}`, v) : await api.post('/assets', v);
      if (file) { const f = new FormData(); f.set('image', file); await api.post(`/assets/${saved.id}/image`, f); }
      return saved;
    },
    onSuccess: (a) => { toast.success(asset ? 'Asset updated' : `Asset ${a.assetCode} created with its QR code`); qc.invalidateQueries(); onClose(); },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Modal title={asset ? `Edit ${asset.assetCode}` : 'Add asset'} onClose={onClose} wide>
      <form onSubmit={handleSubmit((v) => save.mutate(v))}>
        <div className="grid2">
          <Field label="Asset name *" error={errors.name?.message}><input {...register('name')} placeholder="Dell Latitude 5440" /></Field>
          <Field label="Category *" error={errors.categoryId?.message}>
            <select {...register('categoryId')} disabled={!!asset}><option value="">Select…</option>{cats.data?.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </Field>
          <Field label="Brand"><input {...register('brand')} /></Field>
          <Field label="Model"><input {...register('model')} /></Field>
          <Field label="Serial number"><input {...register('serialNumber')} /></Field>
          <Field label="Condition"><select {...register('condition')}>{CONDITIONS.map((c) => <option key={c} value={c}>{label(c)}</option>)}</select></Field>
          <Field label="Purchase date"><input type="date" {...register('purchaseDate')} /></Field>
          <Field label="Purchase cost"><input type="number" step="0.01" min="0" {...register('purchaseCost')} /></Field>
          <Field label="Warranty expiry"><input type="date" {...register('warrantyExpiry')} /></Field>
          <Field label="Vendor"><input {...register('vendor')} /></Field>
        </div>
        <Field label="Description"><textarea {...register('description')} /></Field>
        <Field label="Asset image (optional)"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        {!asset && <p className="muted small">The Asset ID and a permanent QR code are generated automatically on save.</p>}
        <div className="modal-foot"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button></div>
      </form>
    </Modal>
  );
}

function ImportModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const ref = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<{ row: number; message: string }[]>([]);
  const imp = useMutation({
    mutationFn: async () => {
      const f = new FormData(); f.set('file', ref.current!.files![0]);
      return api.post('/assets/import', f);
    },
    onSuccess: (r) => { toast.success(`${r.imported} assets imported`); qc.invalidateQueries(); onClose(); },
    onError: (e: any) => { setErrors(e.errors ?? []); toast.error(e.message); },
  });
  return (
    <Modal title="Bulk import from Excel" onClose={onClose}>
      <p>Columns: Name, Category, Brand, Model, SerialNumber, PurchaseDate, PurchaseCost, WarrantyExpiry, Vendor, Condition. Category must already exist.</p>
      <p><a href="#" onClick={(e) => { e.preventDefault(); api.download('/assets/import-template', 'asset-import-template.xlsx'); }}>Download template</a></p>
      <Field label="Excel file (.xlsx)"><input ref={ref} type="file" accept=".xlsx" /></Field>
      {!!errors.length && <div className="box red alert" style={{ maxHeight: 160, overflowY: 'auto' }}>{errors.map((e, i) => <div key={i}>{e.row ? `Row ${e.row}: ` : ''}{e.message}</div>)}</div>}
      <p className="muted small">All rows are validated first. If any row is wrong, nothing is imported.</p>
      <div className="modal-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={imp.isPending} onClick={() => ref.current?.files?.length ? imp.mutate() : toast.error('Choose a file')}>{imp.isPending ? 'Importing…' : 'Import'}</button></div>
    </Modal>
  );
}

export default function Assets() {
  const nav = useNavigate();
  const { can } = useAuth();
  const list = useList('assets', '/assets', {}, { by: 'createdAt', dir: 'desc' });
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.get('/categories') });
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const rows = list.data?.data ?? [];
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const allOnPage = rows.length > 0 && rows.every((r: any) => picked.includes(r.id));

  return (
    <>
      <div className="page-head">
        <h1>Assets</h1>
        <div className="actions">
          {!!picked.length && <Link className="btn" to={`/stickers?ids=${picked.join(',')}`}><Printer size={15} />QR stickers ({picked.length})</Link>}
          <button className="btn" onClick={() => api.download(`/assets/export${qs({ ...list.params, page: undefined, pageSize: undefined })}`, 'assets.xlsx').catch((e) => toast.error(e.message))}><Download size={15} />Export</button>
          {can('assets:write') && <button className="btn" onClick={() => setImporting(true)}><FileUp size={15} />Import</button>}
          {can('assets:write') && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={15} />Add asset</button>}
        </div>
      </div>
      <Box className="flush">
        <div style={{ padding: 12 }} className="filters">
          <input className="grow" placeholder="Search Asset ID, serial number, name, brand…" value={list.filters.q ?? ''} onChange={(e) => list.setFilter('q', e.target.value)} />
          <select value={list.filters.categoryId ?? ''} onChange={(e) => list.setFilter('categoryId', e.target.value)}><option value="">All categories</option>{cats.data?.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select value={list.filters.status ?? ''} onChange={(e) => list.setFilter('status', e.target.value)}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
          <select value={list.filters.condition ?? ''} onChange={(e) => list.setFilter('condition', e.target.value)}><option value="">All conditions</option>{CONDITIONS.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
          <label className="small"><input type="checkbox" checked={list.filters.archived === '1'} onChange={(e) => list.setFilter('archived', e.target.checked ? '1' : '')} /> Archived</label>
        </div>
        <Table
          rows={rows} loading={list.isLoading} error={list.error} sort={list.sort} onSort={list.setSort} onRow={(r: any) => nav(`/assets/${r.id}`)} emptyText="No assets match these filters"
          cols={[
            { key: 'pick', label: '', render: (r: any) => <input type="checkbox" checked={picked.includes(r.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(r.id)} /> },
            { key: 'assetCode', label: 'Asset ID', sortable: true, render: (r: any) => <b className="mono">{r.assetCode}</b> },
            { key: 'name', label: 'Name', sortable: true },
            { key: 'category', label: 'Category', render: (r: any) => r.category.name },
            { key: 'serialNumber', label: 'Serial no' },
            { key: 'holder', label: 'Assigned to', render: (r: any) => r.currentAssignment?.employee.name ?? '—' },
            { key: 'condition', label: 'Condition', sortable: true, render: (r: any) => <Badge value={r.condition} /> },
            { key: 'status', label: 'Status', sortable: true, render: (r: any) => <Badge value={r.status} /> },
            { key: 'purchaseDate', label: 'Purchased', sortable: true, render: (r: any) => fmtDate(r.purchaseDate) },
          ]}
        />
        {!!rows.length && <div style={{ padding: '6px 12px' }}><label className="small"><input type="checkbox" checked={allOnPage} onChange={() => setPicked(allOnPage ? picked.filter((i) => !rows.some((r: any) => r.id === i)) : [...new Set([...picked, ...rows.map((r: any) => r.id)])])} /> Select all on this page for QR stickers</label></div>}
        {list.data && <Pager page={list.page} pageSize={list.data.pageSize} total={list.data.total} onPage={list.setPage} />}
      </Box>
      {adding && <AssetForm onClose={() => setAdding(false)} />}
      {importing && <ImportModal onClose={() => setImporting(false)} />}
    </>
  );
}
