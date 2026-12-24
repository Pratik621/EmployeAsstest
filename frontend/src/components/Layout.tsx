import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Boxes, ClipboardCheck, FileBarChart, History, LayoutDashboard, LogOut, Menu, PackageMinus, PackagePlus, QrCode, Settings, ShieldCheck, Tags, UserCog, Users, Wrench, Warehouse } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { fmtDateTime } from '../lib/settings';
import { Field, Modal } from './ui';
import { toast } from 'sonner';

function PasswordModal({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const m = useMutation({ mutationFn: () => api.post('/auth/change-password', { current, next }), onSuccess: () => { toast.success('Password changed'); onClose(); }, onError: (e) => toast.error((e as Error).message) });
  return (
    <Modal title="Change password" onClose={onClose}>
      <Field label="Current password"><input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
      <Field label="New password (min 8 characters)"><input type="password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
      <div className="modal-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={next.length < 8 || m.isPending} onClick={() => m.mutate()}>Change</button></div>
    </Modal>
  );
}

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/employees', label: 'Employees', icon: Users },
  { to: '/assets', label: 'Assets', icon: Boxes },
  { to: '/categories', label: 'Asset Categories', icon: Tags },
  { to: '/scanner', label: 'QR Scanner', icon: QrCode },
  { to: '/assign', label: 'Assign Assets', icon: PackagePlus, perm: 'assignments:write' },
  { to: '/return', label: 'Return Assets', icon: PackageMinus, perm: 'returns:write' },
  { to: '/stock', label: 'Stock Inventory', icon: Warehouse },
  { to: '/history', label: 'Asset History', icon: History },
  { to: '/maintenance', label: 'Maintenance', icon: Wrench },
  { to: '/clearance', label: 'Exit Clearance', icon: ClipboardCheck, perm: 'clearance:read' },
  { to: '/reports', label: 'Reports', icon: FileBarChart },
  { to: '/users', label: 'User Management', icon: UserCog, perm: 'users:manage' },
  { to: '/settings', label: 'Settings', icon: Settings, perm: 'settings:manage' },
];

export default function Layout() {
  const { user, can, logout } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [open, setOpen] = useState(window.innerWidth > 860);
  const [menu, setMenu] = useState<'bell' | 'me' | null>(null);
  const [search, setSearch] = useState('');
  const [pw, setPw] = useState(false);

  const notes = useQuery({ queryKey: ['notifications'], queryFn: () => api.get('/notifications'), refetchInterval: 30_000 });
  const readAll = useMutation({ mutationFn: () => api.put('/notifications/read-all'), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (search.trim()) nav(`/assets?q=${encodeURIComponent(search.trim())}`);
    setSearch('');
  };
  const closeOnMobile = () => window.innerWidth <= 860 && setOpen(false);

  return (
    <div className="shell">
      <aside className={`sidebar ${open ? 'open' : 'closed'}`}>
        <div className="brand">Asset Tracker</div>
        <nav className="nav">
          {NAV.filter((n) => !n.perm || can(n.perm)).map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} onClick={closeOnMobile}><Icon size={17} />{label}</NavLink>
          ))}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="btn icon" onClick={() => setOpen(!open)} aria-label="Toggle menu"><Menu size={18} /></button>
          <form className="grow" onSubmit={onSearch}>
            <input style={{ maxWidth: 380 }} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search assets by ID, serial or name…" />
          </form>
          <div className="menu-wrap">
            <button className="btn icon" onClick={() => setMenu(menu === 'bell' ? null : 'bell')} aria-label="Notifications"><Bell size={18} /></button>
            {!!notes.data?.unread && <span className="dot">{notes.data.unread}</span>}
            {menu === 'bell' && (
              <div className="box menu" style={{ width: 320, maxHeight: 400, overflowY: 'auto' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 14px 8px' }}>
                  <b>Notifications</b>
                  {!!notes.data?.unread && <a href="#" onClick={(e) => { e.preventDefault(); readAll.mutate(); }}>Mark all read</a>}
                </div>
                {!notes.data?.items.length && <div className="state">No notifications</div>}
                {notes.data?.items.map((n: any) => (
                  <p key={n.id} className={`note ${n.isRead ? 'read' : 'unread'}`} style={{ cursor: n.link ? 'pointer' : 'default' }} onClick={() => { if (n.link) nav(n.link); setMenu(null); }}>
                    <b>{n.title}</b><br />{n.message}<br /><span className="muted small">{fmtDateTime(n.createdAt)}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
          <div className="menu-wrap">
            <button className="btn" onClick={() => setMenu(menu === 'me' ? null : 'me')}><ShieldCheck size={16} />{user?.name}</button>
            {menu === 'me' && (
              <div className="box menu">
                <div style={{ padding: '4px 14px 8px' }}><b>{user?.name}</b><br /><span className="muted small">{user?.email}<br />{user?.role.replace('_', ' ')}</span></div>
                <button className="item" onClick={() => { setPw(true); setMenu(null); }}>Change password</button>
                <button className="item" onClick={() => { logout(); nav('/login'); }}><LogOut size={14} /> Sign out</button>
              </div>
            )}
          </div>
        </header>
        <main className="content" onClick={() => menu && setMenu(null)}><Outlet /></main>
        {pw && <PasswordModal onClose={() => setPw(false)} />}
      </div>
    </div>
  );
}
