import { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { canAccessRoute, NAV_ITEMS, type RouteId } from './navigation';
import { AppShell } from './components/layout/AppShell';
import { LoginPage } from './components/pages/LoginPage';
import { DashboardPage } from './components/pages/DashboardPage';
import { EmployeesPage } from './components/pages/EmployeesPage';
import { DevicesPage } from './components/pages/DevicesPage';
import { ShiftsPage } from './components/pages/ShiftsPage';
import { AttendancePage } from './components/pages/AttendancePage';
import { ExceptionsPage } from './components/pages/ExceptionsPage';
import { RequestsPage } from './components/pages/RequestsPage';
import { ReportsPage } from './components/pages/ReportsPage';
import { AdminPage } from './components/pages/AdminPage';
import { AlertBanner } from './components/ui/AlertBanner';

function AppContent() {
  const { user, isAuthenticated } = useAuth();
  const [route, setRoute] = useState<RouteId>('dashboard');

  if (!isAuthenticated || !user) {
    return <LoginPage />;
  }

  const allowed = canAccessRoute(user.role, route);
  const currentNav = NAV_ITEMS.find((n) => n.id === route) || NAV_ITEMS[0];

  const renderPage = () => {
    if (!allowed) {
      return (
        <AlertBanner
          variant="error"
          title="غير مصرح بالوصول (403)"
          message={`دورك الحالي (${user.roleLabelAr}) لا يملك صلاحية عرض شاشة «${currentNav.label}». يُطبّق التحقق من الصلاحيات على كل من الواجهة والخادم.`}
        />
      );
    }

    switch (route) {
      case 'dashboard':
        return <DashboardPage onNavigate={setRoute} />;
      case 'employees':
        return <EmployeesPage />;
      case 'devices':
        return <DevicesPage />;
      case 'shifts':
        return <ShiftsPage />;
      case 'attendance':
        return <AttendancePage />;
      case 'exceptions':
        return <ExceptionsPage />;
      case 'requests':
        return <RequestsPage />;
      case 'reports':
        return <ReportsPage />;
      case 'admin':
        return <AdminPage />;
      default:
        return <DashboardPage onNavigate={setRoute} />;
    }
  };

  return (
    <AppShell
      activeRoute={route}
      onNavigate={setRoute}
      title={currentNav.label}
      breadcrumb={`مدار الدوام / ${currentNav.section} / ${currentNav.label}`}
      headerAction={
        <div className="hidden text-left text-xs text-slate-500 sm:block whitespace-nowrap">
          {user.branchIds.length === 0 ? 'النطاق: جميع الفروع' : `النطاق: ${user.branchIds.length} فرع مصرح به`}
        </div>
      }
    >
      {renderPage()}
    </AppShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
