import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Download, Plus } from 'lucide-react';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { Badge, Box, EmployeePicker, Field, Modal, Pager, Table } from '../components/ui';
import { useList } from '../lib/useList';
import { fmtDate } from '../lib/settings';

const schema = z.object({
  empCode: z.string().min(1, 'Required'),
  name: z.string().min(2, 'Enter the full name'),
  email: z.string().email('Enter a valid email'),
  phone: z.string().optional(),
  departmentId: z.coerce.number({ invalid_type_error: 'Choose a department' }).int().positive('Choose a department'),
  designation: z.string().optional(),
  joiningDate: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'RESIGNED', 'TERMINATED']),
});
type Form = z.infer<typeof schema>;

export function EmployeeForm({ employee, onClose }: { employee?: any; onClose: () => void }) {
  const qc = useQueryClient();
  const deps = useQuery({ queryKey: ['departments'], queryFn: () => api.get('/departments') });
  const [manager, setManager] = useState<any>(employee?.manager ?? null);
  const [file, setFile] = useState<File | null>(null);
  const { register, handleSubmit, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: employee
      ? { ...employee, phone: employee.phone ?? '', designation: employee.designation ?? '', joiningDate: employee.joiningDate?.slice(0, 10) ?? '' }
      : { status: 'ACTIVE' },
  });
  const save = useMutation({
    mutationFn: async (v: Form) => {
      const body = { ...v, managerId: manager?.id ?? null };
      const saved = employee ? await api.put(`/employees/${employee.id}`, body) : await api.post('/employees', body);
      if (file) { const f = new FormData(); f.set('image', file); await api.post(`/employees/${saved.id}/image`, f); }
      return saved;
    },
    onSuccess: () => { toast.success(employee ? 'Employee updated' : 'Employee added'); qc.invalidateQueries(); onClose(); },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Modal title={employee ? 'Edit employee' : 'Add employee'} onClose={onClose} wide>
      <form onSubmit={handleSubmit((v) => save.mutate(v))}>
        <div className="grid2">
          <Field label="Employee ID *" error={errors.empCode?.message}><input {...register('empCode')} /></Field>
          <Field label="Full name *" error={errors.name?.message}><input {...register('name')} /></Field>
          <Field label="Email *" error={errors.email?.message}><input type="email" {...register('email')} /></Field>
          <Field label="Phone"><input {...register('phone')} /></Field>
          <Field label="Department *" error={errors.departmentId?.message}>
            <select {...register('departmentId')}><option value="">Select…</option>{deps.data?.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </Field>
          <Field label="Designation"><input {...register('designation')} /></Field>
          <Field label="Joining date"><input type="date" {...register('joiningDate')} /></Field>
          <Field label="Status">
            <select {...register('status')}>{['ACTIVE', 'INACTIVE', 'RESIGNED', 'TERMINATED'].map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}</select>
          </Field>
        </div>
        <Field label="Reporting manager"><EmployeePicker value={manager} onPick={setManager} /></Field>
        <Field label="Profile image (optional)"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        {employee && <p className="muted small">Setting status to Resigned or Terminated starts the exit clearance process.</p>}
        <div className="modal-foot"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button></div>
      </form>
    </Modal>
  );
}

export default function Employees() {
  const nav = useNavigate();
  const { can } = useAuth();
  const list = useList('employees', '/employees', {}, { by: 'createdAt', dir: 'desc' });
  const deps = useQuery({ queryKey: ['departments'], queryFn: () => api.get('/departments') });
  const [adding, setAdding] = useState(false);
  return (
    <>
      <div className="page-head">
        <h1>Employees</h1>
        <div className="actions">
          <button className="btn" onClick={() => api.download(`/employees/export${qs({ ...list.params, page: undefined, pageSize: undefined })}`, 'employees.xlsx').catch((e) => toast.error(e.message))}><Download size={15} />Export Excel</button>
          {can('employees:write') && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={15} />Add employee</button>}
        </div>
      </div>
      <Box className="flush">
        <div style={{ padding: 12 }} className="filters">
          <input className="grow" placeholder="Search name, employee ID or email…" value={list.filters.q ?? ''} onChange={(e) => list.setFilter('q', e.target.value)} />
          <select value={list.filters.departmentId ?? ''} onChange={(e) => list.setFilter('departmentId', e.target.value)}>
            <option value="">All departments</option>{deps.data?.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select value={list.filters.status ?? ''} onChange={(e) => list.setFilter('status', e.target.value)}>
            <option value="">All statuses</option>{['ACTIVE', 'INACTIVE', 'RESIGNED', 'TERMINATED'].map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}
          </select>
        </div>
        <Table
          rows={list.data?.data} loading={list.isLoading} error={list.error} sort={list.sort} onSort={list.setSort} onRow={(r: any) => nav(`/employees/${r.id}`)}
          emptyText="No employees match these filters"
          cols={[
            { key: 'empCode', label: 'Employee ID', sortable: true },
            { key: 'name', label: 'Name', sortable: true },
            { key: 'department', label: 'Department', render: (r: any) => r.department?.name },
            { key: 'designation', label: 'Designation' },
            { key: 'joiningDate', label: 'Joined', sortable: true, render: (r: any) => fmtDate(r.joiningDate) },
            { key: 'currentAssets', label: 'Assets held' },
            { key: 'status', label: 'Status', sortable: true, render: (r: any) => <Badge value={r.status} /> },
          ]}
        />
        {list.data && <Pager page={list.page} pageSize={list.data.pageSize} total={list.data.total} onPage={list.setPage} />}
      </Box>
      {adding && <EmployeeForm onClose={() => setAdding(false)} />}
    </>
  );
}
