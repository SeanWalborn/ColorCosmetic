import { Link, Route, Routes } from 'react-router-dom';
import AppLayout from './layouts/AppLayout';
import Dashboard from './pages/Dashboard';
import Projects from './pages/Projects';
import ColorLibrary from './pages/ColorLibrary';
import ColorDetail from './pages/ColorDetail';
import Reports from './pages/Reports';
import Profile from './pages/Profile';
import ItemDetail from './pages/ItemDetail';
import ProjectDetail from './pages/ProjectDetail';
import Account from './pages/Account';
import Company from './pages/Company';
import Landing from './pages/Landing';
import { UserProvider } from './state/UserContext';
import { WorkspaceProvider } from './state/WorkspaceContext';

function DemoWorkspace() {
  return <UserProvider><WorkspaceProvider><AppLayout/></WorkspaceProvider></UserProvider>;
}

export default function App() {
  return <Routes>
    <Route index element={<Landing/>}/>
    <Route path="about/:section" element={<Landing/>}/>
    <Route element={<Landing workspace/>}>
      <Route path="company/:companyId" element={<Company/>}/>
      <Route path="account/profile" element={<Company profileOnly/>}/>
      <Route path="account/reset-request" element={<Account mode="reset-request"/>}/>
      <Route path="account/reset/:token" element={<Account mode="reset"/>}/>
      <Route path="account/invitation/:token" element={<Account mode="invitation"/>}/>
    </Route>
    <Route element={<DemoWorkspace/>}>
      <Route path="demo" element={<Dashboard/>}/>
      <Route path="projects" element={<Projects/>}/>
      <Route path="projects/:projectId" element={<ProjectDetail/>}/>
      <Route path="projects/:projectId/items/:itemId" element={<ItemDetail/>}/>
      <Route path="colors" element={<ColorLibrary/>}/>
      <Route path="colors/:colorId" element={<ColorDetail/>}/>
      <Route path="reports" element={<Reports/>}/>
      <Route path="profile" element={<Profile/>}/>
      <Route path="*" element={<div className="coming-note"><h1>Page not found</h1><Link className="text-link" to="/demo">Return to dashboard</Link></div>}/>
    </Route>
  </Routes>;
}
