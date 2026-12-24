import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import { api, qs } from '../api';
import { Box, EmployeePicker, Table } from '../components/ui';
import { tableReport } from '../lib/pdf';
import { useSettings } from '../lib/settings';

const TYPES: [string, string][] = [
  ['assets', 'Total asset inventory'], ['available', 'Available stock'], ['assigned', 'Assigned assets'], ['employee-wise', 'Employee-wise assets'],
  ['department-wise', 'Department-wise assets'], ['assignments', 'Asset assignment history'], ['returns', 'Asset return history'],
  ['pending-returns', 'Pending asset returns'], ['damaged', 'Damaged assets'], ['lost', 'Lost assets'], ['maintenance', 'Maintenance history'], ['employee-clearance', 'Employee exit clearance'],
];

export default function Reports() {
  const [sp] = useSearchParams();
  const settings = useSettings();
  const [type, setType] = useState(sp.get('type') && TYPES.some((t) => t[0] === sp.get('type')) ? sp.get('type')! : 'assets');
  const [f, setF] = useState<Record<string, string>>({});
  const [emp, setEmp] = useState<any>(null);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const params = { ...f, employeeId: emp?.id };
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.get('/categories') });
  const deps = useQuery({ queryKey: ['departments'], queryFn: () => api.get('/departments') });
  const report = useQuery({ queryKey: ['report', type, params], queryFn: () => api.get(`/reports/${type}${qs(params)}`) });
  const r = report.data;
  return (
    <>
      <div className="page-head">
        <h1>Reports</h1>
        <div className="actions">
          <button className="btn" disabled={!r} onClick={() => api.download(`/reports/${type}${qs({ ...params, format: 'xlsx' })}`, `${type}.xlsx`).catch((e) => toast.error(e.message))}><FileSpreadsheet size={15} />Excel</button>
          <button className="btn" disabled={!r?.rows.length} onClick={() => tableReport(r.title, r.columns, r.rows, settings.data?.company_name)}><FileDown size={15} />PDF</button>
        </div>
      </div>
      <Box className="flush">
        <div style={{ padding: 12 }} className="filters">
          <select value={type} onChange={(e) => setType(e.target.value)} style={{ minWidth: 230 }}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select value={f.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value)}><option value="">All categories</option>{cats.data?.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select value={f.departmentId ?? ''} onChange={(e) => set('departmentId', e.target.value)}><option value="">All departments</option>{deps.data?.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <label className="small">From<input type="date" value={f.from ?? ''} onChange={(e) => set('from', e.target.value)} /></label>
          <label className="small">To<input type="date" value={f.to ?? ''} onChange={(e) => set('to', e.target.value)} /></label>
          <div style={{ minWidth: 240 }}><EmployeePicker value={emp} onPick={setEmp} placeholder="Filter by employee…" /></div>
        </div>
        <p className="muted small" style={{ padding: '0 12px' }}>Date range applies to assignment, return, maintenance and history reports.</p>
        <Table rows={r?.rows} loading={report.isLoading} error={report.error} emptyText="No data for these filters" cols={(r?.columns ?? []).map((c: any) => ({ key: c.key, label: c.label }))} />
      </Box>
    </>
  );
}
