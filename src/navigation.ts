import type { ComponentType } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  ClipboardCheck,
  Clock,
  Cpu,
  FileBarChart2,
  LayoutDashboard,
  ShieldCheck,
} from 'lucide-react';
import type { UserRole } from './shared/types';

export type RouteId =
  | 'dashboard'
  | 'employees'
  | 'devices'
  | 'shifts'
  | 'attendance'
  | 'exceptions'
  | 'requests'
  | 'reports'
  | 'admin';

export interface NavItem {
  id: RouteId;
  label: string;
  section: string;
  icon: ComponentType<{ className?: string }>;
  roles: UserRole[];
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'لوحة التحكم',
    section: 'الرئيسية',
    icon: LayoutDashboard,
    roles: ['Admin', 'HR', 'Supervisor', 'Employee', 'Payroll', 'Auditor'],
  },
  {
    id: 'employees',
    label: 'الهيكل والموظفون',
    section: 'البيانات الأساسية',
    icon: Building2,
    roles: ['Admin', 'HR', 'Supervisor', 'Auditor'],
  },
  {
    id: 'devices',
    label: 'الأجهزة والمزامنة',
    section: 'البيانات الأساسية',
    icon: Cpu,
    roles: ['Admin', 'HR', 'Auditor'],
  },
  {
    id: 'shifts',
    label: 'الورديات والعطل',
    section: 'الدوام والحضور',
    icon: CalendarClock,
    roles: ['Admin', 'HR', 'Supervisor', 'Auditor'],
  },
  {
    id: 'attendance',
    label: 'الحركات والحضور',
    section: 'الدوام والحضور',
    icon: Clock,
    roles: ['Admin', 'HR', 'Supervisor', 'Employee', 'Payroll', 'Auditor'],
  },
  {
    id: 'exceptions',
    label: 'مركز الاستثناءات',
    section: 'الدوام والحضور',
    icon: AlertTriangle,
    roles: ['Admin', 'HR', 'Supervisor', 'Auditor'],
  },
  {
    id: 'requests',
    label: 'الطلبات والاعتمادات',
    section: 'العمليات والتقارير',
    icon: ClipboardCheck,
    roles: ['Admin', 'HR', 'Supervisor', 'Employee', 'Auditor'],
  },
  {
    id: 'reports',
    label: 'التقارير وإقفال الفترات',
    section: 'العمليات والتقارير',
    icon: FileBarChart2,
    roles: ['Admin', 'HR', 'Payroll', 'Auditor'],
  },
  {
    id: 'admin',
    label: 'الإدارة وسجل التدقيق',
    section: 'الحوكمة',
    icon: ShieldCheck,
    roles: ['Admin', 'HR', 'Auditor'],
  },
];

export function canAccessRoute(role: UserRole, routeId: RouteId): boolean {
  const item = NAV_ITEMS.find((n) => n.id === routeId);
  return item ? item.roles.includes(role) : false;
}
