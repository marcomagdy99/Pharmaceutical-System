# PharmaCare Backend (Supabase + Vercel Free Stack)

باك إند منفصل تماماً عن ملفات الفرونت إند الحالية — يعتمد على:
- **Node.js + Express** (يعمل محلياً أو كـ Serverless على **Vercel Free**).
- **Supabase PostgreSQL** (500MB مجاناً).
- **Supabase Storage** (1GB مجاناً لرفع صور فواتير المصاريف ومرفقات الإجازات حتى 5MB للملف).

## خطوات التشغيل السريعة (5 دقائق)

### 1. تجهيز Supabase (مجاني بدون فيزا)
1. أنشئ مشروعاً جديداً على [supabase.com](https://supabase.com).
2. افتح **SQL Editor** والصق محتوى ملف `supabase/schema.sql` واضغط **Run**.
3. افتح **Storage** ← **New Bucket** باسم `pharmacare-uploads` (اجعله **Private** لأن السيرفر يولّد Signed URLs آمنة).
4. من **Project Settings → Database** انسخ رابط الاتصال (`Connection string` - Transaction Pooler) ومن **Project Settings → API** انسخ `SUPABASE_URL` و `service_role` key.

### 2. التشغيل المحلي للتجربة
```bash
cd backend
cp .env.example .env
# عدّل القيم داخل .env
npm install
npm run dev
```
اختبر الصحة عبر: `GET http://localhost:4000/api/health`

### 3. ترحيل بياناتك الحالية من Firestore (اختياري)
```bash
FIREBASE_API_KEY=... FIREBASE_ADMIN_EMAIL=admin@pharmacare.com FIREBASE_ADMIN_PASSWORD=... npm run migrate:firestore
```

### 4. الرفع مجاناً على Vercel
- أنشئ مشروعاً جديداً على Vercel واجعل **Root Directory** = `backend` (أو نفّذ `vercel` من داخل مجلد `backend`).
- أضف متغيرات `.env` في **Vercel Environment Variables** وانشر!

## الـ Endpoints المتوفرة حالياً
- `GET  /api/health` — فحص اتصال السيرفر وPostgreSQL.
- `POST /api/auth/login` — تسجيل دخول بالبريد + bcrypt + Rate Limit (5 محاولات/15 دقيقة).
- `GET  /api/auth/me` — بيانات المستخدم الحالي من JWT.
- `GET  /api/auth/branding` — مسار عام غير مصادق يقرأ تخصيص واجهة الدخول (`logoUrl`, `tagline`, `desc`, `gradient`) من `app_state`/`company_settings` مع تعقيم صارم لروابط الصور ومنع حقن CSS في `gradient` (حصره في `linear-gradient(...)` بأكواد Hex) لكي يظهر شعار ولون الشركة على أي جهاز قبل تسجيل الدخول (`v387`).
- `PUT  /api/auth/password` — تغيير كلمة المرور للمستخدم الحالي (محظور برمز `403` أثناء جلسة الانتحال `impersonatedBy`).
- `POST /api/auth/impersonate` — تبديل جلسة الأدمن إلى موظف نشط (`v417`) وإصدار JWT مؤقت (ساعتان) يحمل `impersonatedBy` مع تسجيل `ADMIN_IMPERSONATE` في `audit_logs` وحفظ توكن الأدمن الأصلي في الواجهة (`impersonating_admin_jwt`).
- `POST /api/auth/confirm-reset` — تفعيل كلمة المرور الجديدة برمز الاستعادة.
- `GET/POST /api/users` — إدارة الموظفين (Admin/HR فقط للإضافة، مقيد بالشجرة للمديرين، مع قبول `id` مطابق للفرونت).
- `PUT /api/users/:id/password` — تحديث كلمة مرور الموظف من Admin/HR مع تفعيل `must_change_password = TRUE` (حظر تعديل Admin من HR، وبحث احتياطي بالبريد، وتسجيل `USER_PASSWORD_UPDATED` في `audit_logs`).
- `PATCH /api/users/:id/status` — تفعيل/تعطيل حساب الموظف (`Active` / `Inactive`) مباشرة في PostgreSQL لفرض إبطال الجلسة/التوكن فوراً عبر `requireAuth` (Admin/HR مع حظر تعديل Admin من HR ومنع تعطيل النفس).
- `POST /api/users/:id/reset-password` — إصدار رابط/رمز استعادة مؤقت (30 دقيقة) وتسجيله في `audit_logs` (مع دعم البحث الاحتياطي بالبريد).
- `/api/state/*` (`master`, `distributor-sales`, `visits`) — محمية بحواجز الأدوار ومنع التعديل على `general_manager` ومنع الموافقة الذاتية وتصعيد الصلاحيات، مع عزل الشجرة التنظيمية لكل صف (`getSubordinateIds` / الخطوط) وتعقيم مدخلات XSS (`<script>`/`<iframe>`/`javascript:`) ومنع حذف سجلات الغير. راجع [BACKEND_MIGRATION_ROADMAP.md](../BACKEND_MIGRATION_ROADMAP.md) لجرد الثغرات المغلقة والمتبقية بالتفصيل.
- `GET/POST /api/visits` — تسجيل وجلب الزيارات مع `idempotencyKey` ومنع كتابة `general_manager`.
- `POST /api/uploads/receipts` — رفع صور الفواتير/PDF (حد 5MB) إلى Supabase Storage.
- `GET/POST /api/leaves` و `PUT /api/leaves/:id/decision` — إدارة الإجازات والاعتمادات المتسلسلة (منع الموافقة الذاتية + GM عرض فقط).
- `GET/POST /api/expenses` و `PUT /api/expenses/:id/decision` — المصاريف بآلة حالات صارمة (`approve` / `reject` / `disburse`).
- `GET/POST /api/services` و `PUT /api/services/:id/decision` — الخدمات والخدمات المشتركة داخل Database Transactions ذرية.
- `GET /api/reports/achievements` و `GET /api/reports/costing` — تقارير الإنجازات (بـ `territory_history` SCD Type 2) والتكاليف (مع حظر HR).


### عقود الأداء للشيتات الكبيرة (`v398` – `v404`)
- `PUT /api/state/distributor-sales` — يدعم `mode: 'replace' | 'append'` لاستقبال الدفعات المقسمة (`3,500` صف/دفعة) لتجاوز حد Vercel (4.5 MB).
- `GET /api/state/distributor-sales?since=<ms>` — يرجع `{ unchanged: true, updatedAt }` لتفادي تنزيل 20 MB عند عدم وجود تغييرات.
- `POST /api/reports/pharmacy-sales` — فلترة وحساب KPIs وPagination (100 صف) من السيرفر (~35 KB للرد؛ مع Fallback محلي تلقائي في `js/sales-report.js`).
- `GET /api/reports/sales-summary` — ملخص مجمّع للمبيعات (~150 KB بدلاً من 20 MB) يُستخدم في `Dashboard` و`Reports`, مع دعم `?since=`.
- *(نقل الباك إند: إذا نُقل نفس كود Node.js لاستضافة أخرى لا يتغير شيء؛ وإذا أُعيد بناء الباك إند بلغة مختلفة يجب توفير هذه العقود الأربعة فقط مع بقاء كل تحسينات الفرونت إند مستقلة).*
- `distributor_sales_records` (`backend/src/utils/salesStore.js` + `schema.sql`) — جدول SQL مفهرس بـ 6 Indexes مع ترحيل تلقائي من `app_state`، يخدم `state.js` و `reports.js` مباشرة بدون تعديل الفرونت إند.
- `GET /api/state/master?since=<ms>` (`v405`) — يفحص `updated_at` أولاً ويرجّع `{ unchanged: true, updatedAt }` لتقليل Supabase Egress، مع Polling كل `60s` في `js/firebase-sync.js`.
- `POST /api/reports/pharmacy-sales` (`v408`) — يدعم `searchQuery`، `salesType: 'returns'`، `viewMode: 'grouped'` (تجميع الصيدليات)، و`sortBy`.
- `GET /api/state/chat?since=<ms>` و `POST /api/state/chat` و `POST /api/state/chat/read` (`v413`) — مزامنة الشات المؤسسي بين الأجهزة عبر جدول `chat_messages` مع تتبع `read_by` في الجروبات.

### تقوية الأمان (Security Hardening)
- **تحديد المحاولات ومدة الجلسة (`src/routes/auth.js`):** `loginLimiter` مضبوط على `5` محاولات فاشلة كل `15` دقيقة، ومدة JWT الافتراضية `24h` (قابلة للضبط عبر `JWT_EXPIRES_IN`).
- **معالج الأخطاء العام (`api/index.js`):** إضافة Global Error Handler يرجّع رسائل JSON عامة لأخطاء CORS وJSON والأخطاء غير المتوقعة بدون كشف أي Stack Trace أو مسارات ملفات.
- **عزل تقارير المبيعات (`src/routes/reports.js`):** مسار `GET /api/reports/sales-summary` يحظر `hr` (`403`) ويقيد الصفوف المرجعة حسب شجرة وخطوط المستخدم (`repId` / `dmId` / `lmId` / `lineId`).
- **تفعيل RLS (`supabase/schema.sql`):** إضافة `ENABLE ROW LEVEL SECURITY` على جميع الجداول (18 جدولاً) لمنع أي وصول مباشر عبر `anon` / PostgREST.
