import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import { Box, ErrorState, Loading, Empty, label } from '../components/ui';
import { fmtDateTime } from '../lib/settings';

const PALETTE = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#9ca3af', '#ea580c', '#4f46e5', '#0d9488'];
const COND_COLOR: Record<string, string> = { NEW: '#2563eb', GOOD: '#16a34a', FAIR: '#d97706', DAMAGED: '#dc2626' };

export default function Dashboard() {
  const { data, isLoading, error } = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get('/dashboard') });
  if (isLoading) return <Loading />;
  if (error) return <ErrorState error={error} />;
  const s = data.stats;
  const tiles: [string, number, string, string, string?][] = [
    ['Total Employees', s.totalEmployees, '', '/employees'],
    ['Total Assets', s.totalAssets, '', '/assets'],
    ['Assigned', s.assigned, '', '/assets?status=ASSIGNED'],
    ['Available', s.available, 'green', '/assets?status=AVAILABLE'],
    ['Under Repair', s.underRepair, 'orange', '/assets?status=UNDER_REPAIR'],
    ['Damaged', s.damaged, 'red', '/assets?status=DAMAGED'],
    ['Lost', s.lost, 'purple', '/assets?status=LOST'],
    ['Pending Returns', s.pendingReturns, 'orange', '/reports?type=pending-returns'],
    ['Employees in Exit', s.employeesInExit, 'grey', '/clearance'],
  ];
  const split = [
    { name: 'Assigned', value: s.assigned, color: '#2563eb' }, { name: 'Available', value: s.available, color: '#16a34a' },
    { name: 'Repair', value: s.underRepair, color: '#d97706' }, { name: 'Damaged', value: s.damaged, color: '#dc2626' }, { name: 'Lost', value: s.lost, color: '#7c3aed' },
  ];
  return (
    <>
      <div className="page-head"><h1>Dashboard</h1></div>
      <div className="stats">
        {tiles.map(([l, n, c, to]) => (
          <Link key={l} to={to} className="stat-link"><Box color={c} className="stat"><div className="num">{n}</div><div className="lbl">{l}</div></Box></Link>
        ))}
      </div>
      <div className="charts">
        <Box><h2>Assets by category</h2><div className="chart-h">
          {data.byCategory.length ? <ResponsiveContainer><PieChart><Pie data={data.byCategory} dataKey="value" nameKey="name" outerRadius={85} label={(e: any) => e.value}>{data.byCategory.map((_: any, i: number) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}</Pie><Tooltip /><Legend /></PieChart></ResponsiveContainer> : <Empty />}
        </div></Box>
        <Box><h2>Assigned vs available</h2><div className="chart-h">
          <ResponsiveContainer><BarChart data={split}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="value">{split.map((x) => <Cell key={x.name} fill={x.color} />)}</Bar></BarChart></ResponsiveContainer>
        </div></Box>
        <Box><h2>Monthly assignments and returns</h2><div className="chart-h">
          <ResponsiveContainer><LineChart data={data.monthly}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="month" fontSize={11} /><YAxis allowDecimals={false} /><Tooltip /><Legend />
            <Line type="monotone" dataKey="assignments" name="Assigned" stroke="#2563eb" strokeWidth={2} /><Line type="monotone" dataKey="returns" name="Returned" stroke="#16a34a" strokeWidth={2} /></LineChart></ResponsiveContainer>
        </div></Box>
        <Box><h2>Asset condition</h2><div className="chart-h">
          {data.byCondition.length ? <ResponsiveContainer><PieChart><Pie data={data.byCondition} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} label={(e: any) => e.value}>{data.byCondition.map((c: any) => <Cell key={c.name} fill={COND_COLOR[c.name]} />)}</Pie><Tooltip formatter={(v, n) => [v, label(String(n))]} /><Legend formatter={(v) => label(String(v))} /></PieChart></ResponsiveContainer> : <Empty />}
        </div></Box>
      </div>
      <Box><h2>Recent activity</h2>
        {!data.recent.length && <Empty text="No activity yet" />}
        <div className="timeline">
          {data.recent.map((r: any) => (
            <div key={r.id} className={`tl ${r.action === 'ASSIGNED' || r.action === 'REASSIGNED' ? '' : r.action === 'RETURNED' ? 'green' : r.action.includes('REPAIR') ? 'orange' : r.action.includes('LOST') || r.action.includes('DAMAGED') ? 'red' : 'grey'}`}>
              <Link to={`/assets/${r.assetId}`}>{r.text}</Link><div className="when">{fmtDateTime(r.at)}</div>
            </div>
          ))}
        </div>
      </Box>
    </>
  );
}
