import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { api } from '../api';
import { Badge, Box, Field, Modal, Table } from '../components/ui';
import { fmtDate } from '../lib/settings';

const schema = z.object({
  name: z.string().min(2, 'Enter a name'),
  email: z.string().email('Enter a valid email'),
  roleId: z.coerce.number({ invalid_type_error: 'Choose a role' }).int().positive('Choose a role'),
  isActive: z.boolean(),
  password: z.string().optional(),
});

function UserForm({ user, onClose }: { user?: any; onClose: () => void }) {
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get('/roles') });
  const { register, handleSubmit, setError, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: user ? { name: user.name, email: user.email, roleId: user.role.id, isActive: user.isActive, password: '' } : { isActive: true, password: '' },
  });
  const save = useMutation({
    mutationFn: (v: z.infer<typeof schema>) => (user ? api.put(`/users/${user.id}`, v) : api.post('/users', v)),
    onSuccess: () => { toast.success('User saved'); qc.invalidateQueries(); onClose(); },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Modal title={user ? 'Edit user' : 'Add user'} onClose={onClose}>
      <form onSubmit={handleSubmit((v) => {
        if (!user && (v.password ?? '').length < 8) return setError('password', { message: 'At least 8 characters' });
        save.mutate(v);
      })}>
        <Field label="Name" error={errors.name?.message}><input {...register('name')} /></Field>
        <Field label="Email" error={errors.email?.message}><input type="email" {...register('email')} /></Field>
        <Field label="Role" error={errors.roleId?.message}><select {...register('roleId')}><option value="">Select…</option>{roles.data?.map((r: any) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></Field>
        <Field label={user ? 'New password (leave empty to keep)' : 'Password'} error={errors.password?.message}><input type="password" autoComplete="new-password" {...register('password')} /></Field>
        {user && <label><input type="checkbox" {...register('isActive')} /> Account active</label>}
        <div className="modal-foot"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={save.isPending}>Save</button></div>
      </form>
    </Modal>
  );
}

export default function Users() {
  const [edit, setEdit] = useState<any | 'new' | null>(null);
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get('/users') });
  return (
    <>
      <div className="page-head"><h1>User management</h1><button className="btn primary" onClick={() => setEdit('new')}><Plus size={15} />Add user</button></div>
      <Box className="flush">
        <Table rows={users.data} loading={users.isLoading} error={users.error} onRow={setEdit} cols={[
          { key: 'name', label: 'Name' },
          { key: 'email', label: 'Email' },
          { key: 'role', label: 'Role', render: (u: any) => <span className="badge blue">{u.role.label}</span> },
          { key: 'isActive', label: 'Status', render: (u: any) => <Badge value={u.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
          { key: 'createdAt', label: 'Created', render: (u: any) => fmtDate(u.createdAt) },
        ]} />
      </Box>
      <Box color="grey" className="alert" ><p className="small" style={{ margin: 0 }}>
        <b>Super Admin</b>: everything. <b>IT Admin</b>: assets, employees, assign / return / reassign, maintenance. <b>HR</b>: view employees and assets, start exit clearance. <b>Viewer</b>: read-only.
      </p></Box>
      {edit && <UserForm user={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </>
  );
}
