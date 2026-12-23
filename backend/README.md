# حل الخلفية (.NET 8 Clean Architecture) وخريطة الربط التكاملي

يضم مجلد `backend/` الهيكل الكامل المعتمد على Clean Architecture وفق التحليل البرمجي الشامل (TSAD) وقائمة المهام (BE-01 إلى BE-15)، مع استبعاد مهام DevOps (DO-01 إلى DO-05) بالكامل.

## الطبقات (BE-01)
1. `AttendanceSystem.Domain` — الكيانات، التعدادات، الاستثناءات، ومحرك `AttendanceEngine` النقي (خالية من أي تبعيات خارجية).
2. `AttendanceSystem.Application` — الواجهات (`IDeviceAdapter`, `ICurrentUserContext`, `IAttendanceDbContext`, `IConnectionConfigProtector`, `IPasswordHasher`).
3. `AttendanceSystem.Infrastructure` — سياق EF Core (`AppDbContext`) مع القيود الفريدة وGlobal Query Filter لعزل الفروع/الأقسام/الموظف، `AuditSaveChangesInterceptor`، تشفير `AES-256-GCM`، وتجزئة `BCrypt`.
4. `AttendanceSystem.DeviceIntegration` — المحوّل القياسي `StandardPushPullDeviceAdapter` وحساب بصمة منع التكرار `SHA-256` (`DedupeHashHelper`).
5. `AttendanceSystem.BackgroundWorkers` — خدمة `DeviceSyncBackgroundWorker` بتدرج زمني `1m / 5m / 15m` وعزل الأخطاء.
6. `AttendanceSystem.WebApi` — نقاط نهاية `/api/v1/` مع JWT Bearer، Rate Limiting، Swagger، وProblemDetails (RFC 7807).
7. `AttendanceSystem.Tests` — اختبارات وحدة xUnit لمحرك الاحتساب.

## خريطة الربط بين الواجهة الأمامية (FE-01..FE-12) ونقاط النهاية (`/api/v1/`)
| الشاشة | المسارات المستخدمة |
| --- | --- |
| FE-01 / FE-02 المصادقة والجلسة | `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me` |
| FE-04 لوحة التحكم | `GET /api/v1/dashboard` |
| FE-05 الهيكل والموظفون والاستيراد | `GET /api/v1/org`, `POST /api/v1/org/branches`, `GET/POST /api/v1/employees`, `POST /api/v1/employees/{id}/transfer`, `POST /api/v1/employees/{id}/device-identities`, `POST /api/v1/employees/import` |
| FE-06 الأجهزة والمزامنة | `GET/POST /api/v1/devices`, `POST /api/v1/devices/{id}/sync` |
| FE-07 الورديات والعطل | `GET/POST /api/v1/shifts`, `POST /api/v1/holidays` |
| FE-08 الحركات الخام والحضور اليومي | `GET /api/v1/punches`, `POST /api/v1/punches/batch`, `GET /api/v1/attendance/days`, `POST /api/v1/attendance/recalculate` |
| FE-09 الاستثناءات والتصحيح اليدوي | `GET /api/v1/exceptions`, `POST /api/v1/exceptions/{id}/resolve` |
| FE-10 الطلبات والاعتمادات | `GET/POST /api/v1/requests`, `POST /api/v1/requests/{id}/decision` |
| FE-11 التقارير وإقفال الفترات | `GET /api/v1/periods`, `POST /api/v1/periods/{id}/close`, `POST /api/v1/periods/{id}/reopen`, `GET /api/v1/reports/payroll-export`, `GET /api/v1/reports/templates` |
| FE-12 الإدارة وسجل التدقيق | `GET/POST /api/v1/admin/users`, `GET /api/v1/audit-logs` |
