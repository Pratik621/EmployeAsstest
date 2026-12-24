import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Box, Confirm, Field, Modal, Table } from '../components/ui';

const schema = z.object({ name: z.string().min(2, 'Enter a name'), prefix: z.string().min(2, '2–6 letters').max(6, '2–6 letters').regex(/^[A-Za-z]+$/, 'Letters only'), description: z.string().optional() });

function CategoryForm({ cat, onClose }: { cat?: any; onClose: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(schema), defaultValues: cat ? { name: cat.name, prefix: cat.prefix, description: cat.description ?? '' } : {} });
  const save = useMutation({
    mutationFn: (v: any) => (cat ? api.put(`/categories/${cat.id}`, v) : api.post('/categories', v)),
    onSuccess: () => { toast.success('Category saved'); qc.invalidateQueries(); onClose(); },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Modal title={cat ? 'Edit category' : 'Add category'} onClose={onClose}>
      <form onSubmit={handleSubmit((v) => save.mutate(v))}>
        <Field label="Name" error={errors.name?.message}><input {...register('name')} /></Field>
        <Field label="Asset ID prefix" error={errors.prefix?.message}><input {...register('prefix')} placeholder="LAP" disabled={cat?._count?.assets > 0} style={{ textTransform: 'uppercase' }} /></Field>
        <p className="muted small">Asset IDs look like PREFIX-0001. The prefix is locked once the category has assets.</p>
        <Field label="Description"><textarea {...register('description')} /></Field>
        <div className="modal-foot"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={save.isPending}>Save</button></div>
      </form>
    </Modal>
  );
}

function Departments() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const [name, setName] = useState('');
  const deps = useQuery({ queryKey: ['departments'], queryFn: () => api.get('/departments') });
  const add = useMutation({ mutationFn: () => api.post('/departments', { name }), onSuccess: () => { setName(''); qc.invalidateQueries({ queryKey: ['departments'] }); }, onError: (e) => toast.error((e as Error).message) });
  const del = useMutation({ mutationFn: (id: number) => api.del(`/departments/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['departments'] }), onError: (e) => toast.error((e as Error).message) });
  return (
    <Box color="purple">
      <h2>Departments</h2>
      {can('employees:write') && <form className="filters" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate(); }}><input className="grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="New department" /><button className="btn primary">Add</button></form>}
      <Table rows={deps.data} loading={deps.isLoading} cols={[
        { key: 'name', label: 'Department' },
        { key: 'n', label: 'Employees', render: (d: any) => d._count.employees },
        { key: 'x', label: '', render: (d: any) => can('employees:write') && !d._count.employees ? <button className="btn icon danger" onClick={() => del.mutate(d.id)}><Trash2 size={14} /></button> : null },
      ]} />
    </Box>
  );
}

export default function Categories() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [edit, setEdit] = useState<any | 'new' | null>(null);
  const [del, setDel] = useState<any>(null);
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.get('/categories') });
  const remove = useMutation({ mutationFn: (id: number) => api.del(`/categories/${id}`), onSuccess: () => { toast.success('Category deleted'); qc.invalidateQueries(); setDel(null); }, onError: (e) => { toast.error((e as Error).message); setDel(null); } });
  return (
    <>
      <div className="page-head"><h1>Asset categories</h1>{can('assets:write') && <button className="btn primary" onClick={() => setEdit('new')}><Plus size={15} />Add category</button>}</div>
      <div className="two-col">
        <Box className="flush">
          <Table rows={cats.data} loading={cats.isLoading} error={cats.error} cols={[
            { key: 'prefix', label: 'Prefix', render: (c: any) => <b className="mono">{c.prefix}</b> },
            { key: 'name', label: 'Category' },
            { key: 'n', label: 'Assets', render: (c: any) => c._count.assets },
            { key: 'description', label: 'Description' },
            { key: 'x', label: '', render: (c: any) => can('assets:write') ? (
              <span style={{ display: 'flex', gap: 4 }}>
                <button className="btn icon" onClick={() => setEdit(c)}><Pencil size={14} /></button>
                {!c._count.assets && <button className="btn icon danger" onClick={() => setDel(c)}><Trash2 size={14} /></button>}
              </span>) : null },
          ]} />
        </Box>
        <Departments />
      </div>
      {edit && <CategoryForm cat={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
      {del && <Confirm title="Delete category" danger confirmText="Delete" busy={remove.isPending} onYes={() => remove.mutate(del.id)} onClose={() => setDel(null)} text={<>Delete category <b>{del.name}</b>?</>} />}
    </>
  );
}
