import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import Layout from './components/Layout';
import { Loading } from './components/ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Employees from './pages/Employees';
import EmployeeDetail from './pages/EmployeeDetail';
import Assets from './pages/Assets';
import AssetDetail from './pages/AssetDetail';
import Categories from './pages/Categories';
import Scanner, { AssetScan, EmployeeScan } from './pages/Scanner';
import Assign from './pages/Assign';
import Return from './pages/Return';
import Stock from './pages/Stock';
import History from './pages/History';
import Maintenance from './pages/Maintenance';
import { ClearanceList, ClearanceDetail } from './pages/Clearance';
import Reports from './pages/Reports';
import Users from './pages/Users';
import Settings from './pages/Settings';
import Stickers from './pages/Stickers';

function Guard({ perm, children }: { perm?: string; children: React.ReactNode }) {
  const { user, loading, can } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to={`/login?from=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (perm && !can(perm)) return <div className="content"><div className="box red">You do not have access to this page.</div></div>;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Guard><Layout /></Guard>}>
        <Route index element={<Dashboard />} />
        <Route path="employees" element={<Employees />} />
        <Route path="employees/:id" element={<EmployeeDetail />} />
        <Route path="assets" element={<Assets />} />
        <Route path="assets/:id" element={<AssetDetail />} />
        <Route path="stickers" element={<Stickers />} />
        <Route path="categories" element={<Categories />} />
        <Route path="scanner" element={<Scanner />} />
        <Route path="scan/:token" element={<AssetScan />} />
        <Route path="e/:token" element={<EmployeeScan />} />
        <Route path="assign" element={<Guard perm="assignments:write"><Assign /></Guard>} />
        <Route path="return" element={<Guard perm="returns:write"><Return /></Guard>} />
        <Route path="stock" element={<Stock />} />
        <Route path="history" element={<History />} />
        <Route path="maintenance" element={<Maintenance />} />
        <Route path="clearance" element={<Guard perm="clearance:read"><ClearanceList /></Guard>} />
        <Route path="clearance/:employeeId" element={<Guard perm="clearance:read"><ClearanceDetail /></Guard>} />
        <Route path="reports" element={<Reports />} />
        <Route path="users" element={<Guard perm="users:manage"><Users /></Guard>} />
        <Route path="settings" element={<Guard perm="settings:manage"><Settings /></Guard>} />
        <Route path="*" element={<div className="state">Page not found</div>} />
      </Route>
    </Routes>
  );
}
