# Speed Net Khulna — Office Management & ISP Operations Platform

[![Deploy](https://github.com/jonyspeednet-alt/office-speednetkhulna-com/actions/workflows/deploy.yml/badge.svg)](https://github.com/jonyspeednet-alt/office-speednetkhulna-com/actions/workflows/deploy.yml)

Full-stack ERP, HR, support ticketing, and channel partner billing platform for **Speed Net Khulna** (`office.speednetkhulna.com` & `partner.speednetkhulna.com`).

---

## 🏗️ Repository Architecture

This monorepo houses the backend API, web portals, mobile app, and background workers:

| Directory | Description | Stack / Runtime |
|---|---|---|
| [`server/`](server/) | Core REST API, cron jobs, biometric push receiver, 3CX CDR webhook, PDF/Excel exports, and host-based static serving | Node.js (`>=22.12`), Express 5, PostgreSQL |
| [`client/`](client/) | Internal Office Management SPA (`office.speednetkhulna.com`) | React 18, Vite 5, React Query, Bootstrap 5 |
| [`client-partner/`](client-partner/) | Channel Partner Portal SPA (`partner.speednetkhulna.com`), served by `server/` via host-based routing | React 18, Vite 5, Bootstrap 5 |
| [`technician-app/`](technician-app/) | Field Technician mobile app (Android & iOS) for assigned tickets, status updates, and photo attachments | Expo (`~53`), React Native (`0.79`), FCM |
| [`whatsapp-worker/`](whatsapp-worker/) | Standalone WhatsApp automation service for approvals and notifications | `whatsapp-web.js`, Puppeteer, Express (`:4010`) |
| [`speednetkhulna.com/`](speednetkhulna.com/) | Public company website static assets | HTML / CSS / PHP |
| [`docs/`](docs/) | Architecture plans, security audits, deployment guides, and operational runbooks | Markdown |
| [`ops/`](ops/) | Deployment scripts and operational utilities | Node.js / Shell |

---

## 🚀 Key Modules & Features

### 1. HR, Attendance & Biometric Access
- **Biometric & Door Access:** ZKTeco push integration, biometric PIN management (with masked/admin-reveal controls), Face/Fingerprint attendance verification, and door/device access logs.
- **Attendance & Leave:** Real-time attendance dashboard, personal attendance (`MyAttendance`), monthly attendance sheets & summaries, leave requests, entitlements, leave reports, and an interactive Leave Calendar (`@fullcalendar/react`).
- **HR Document Generators:** Automated generation for Appointment, Promotion, Salary Increment, NOC, Experience, No-Dues, PIP, Department Change, Punishment, Termination, and Employee of the Month/Year certificates.

### 2. Support Tickets, Call Verification & Field Operations
- **Ticket Lifecycle:** Support ticket queue, status transitions, duplicate detection, search, history, and reporting.
- **3CX CDR & Verification:** 3CX call detail record integration (`3cx-cdr-integration`), verification call workflows, and direct ticket creation from verification calls.
- **Field & Network Ops:** Technician support register, route visits, engineer tasks, router tracking, and live sync with the Expo **SpeedNet Technician** mobile app (`POST /api/support/device-token` FCM push on assignment).

### 3. Channel Partner Billing & Reseller Management
- **Reseller & Bandwidth:** Reseller onboarding, profiles, NOC status, bandwidth requests, and client-grouped Bandwidth Report with styled Excel export.
- **Standardized Partner Billing:** Realized vs. deferred commission calculation, service-period vs. billing-period separation, partner advances (single & bulk Excel import), month-end reconciliation & locking, and immutable financial audit logs (`reseller_financial_audit_log_immutable`).
- **Partner Portal (`client-partner/`):** Dedicated portal for channel partners to view commissions, payment history, invoices, and submit new/edit requests.

### 4. Office Operations, Assets & Procurement
- **IT Assets & Procurement:** Asset Management (V1 & V2), Purchase Orders (Create/View POs), and device handover forms.
- **Internal Workflows:** Office work tracker, implementation approval forms, monthly all-employee meeting minutes, notice management, employee suggestions, and internal phone directory.

### 5. Security, RBAC & Observability
- **Dynamic Access Control:** Database-backed dynamic menus/sidebar, role management, and granular permission overrides.
- **Security Hardening:** JWT authentication, rate limiting, `helmet`, upload magic-byte validation, private upload directory gating, DB SSL verification, and tracked-secrets CI scanning.
- **Logs & Audits:** System logs, billing logs, and immutable audit trails.

---

## 🛠️ Quick Start (Local Development)

### Prerequisites
- **Node.js** `>= 22.12.0`
- **PostgreSQL** (local instance or SSH tunnel to staging/dev DB)
- Environment configuration (see [`docs/SETUP_ENV.md`](docs/SETUP_ENV.md) — never commit `.env` or `secrets/`)

### 1. Start the Backend API
```bash
cd server
npm install
npm run dev          # Starts Express API with --watch (default port 5000)
```

### 2. Start the Office Frontend
```bash
cd client
npm install
npm run dev          # Starts Vite dev server (default port 5173)
```

### 3. Optional Sub-Apps
```bash
# Channel Partner Portal
cd client-partner && npm install && npm run dev

# WhatsApp Worker
cd whatsapp-worker && npm install && npm start

# Technician Mobile App (Expo)
cd technician-app && npm install && npx expo start
```

> **Windows Shortcut:** [`run-local.bat`](run-local.bat) automates starting the DB tunnel (if configured), backend (`:5000`), and frontend (`:5173`).

---

## 🧪 Testing & Validation

```bash
# Backend security & regression test suite (requires PostgreSQL)
cd server
ATTENDANCE_TEST_DATABASE_URL="postgres://<user>:<pass>@127.0.0.1:5432/<db>" npm test

# Backend syntax check
find server -path '*/node_modules' -prune -o -type f \( -name '*.js' -o -name '*.cjs' \) -print0 | xargs -0 -n1 node --check

# Office client lint & production build
cd client && npm run lint && npm run build

# Partner portal production build
cd client-partner && npm run build
```

---

## 🚢 Deployment & Production

### Process Management (PM2)
Production processes are defined in [`ecosystem.config.js`](ecosystem.config.js) with `TZ=Asia/Dhaka`:
- `office-api-a` (port `5002`) & `office-api-b` (port `5003`) — Main API & static frontends
- `whatsapp-worker` (port `4010`) — Standalone WhatsApp Web worker
- `github-webhook` — Pull-model deploy webhook listener

### CI/CD Pipeline
GitHub Actions ([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)) runs on pushes and PRs to `main`:
1. **Tracked Secrets Scan** ([`secrets-scan.yml`](.github/workflows/secrets-scan.yml))
2. **Server Build & Validate** (Node 22 syntax check + `npm test` against PostgreSQL 16)
3. **Client & Partner Builds** (`client` lint/build + `client-partner` build)
4. **SSH Deploy** to production on `main`

### Health Endpoints
- `GET /api/health` — Public liveness check
- `GET /api/health/live` — Process liveness
- `GET /api/health/ready` — Readiness probe (DB connectivity & pool status)

---

## 📚 Documentation

See [`docs/README.md`](docs/README.md) for the full documentation index, including:
- **Setup & Operations:** [`docs/SETUP_ENV.md`](docs/SETUP_ENV.md) · [`docs/DB_BACKUP_RESTORE.md`](docs/DB_BACKUP_RESTORE.md) · [`docs/INCIDENT_PLAYBOOK.md`](docs/INCIDENT_PLAYBOOK.md) · [`QUICK_START_GUIDE.md`](QUICK_START_GUIDE.md) · [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md)
- **Deployment:** [`docs/GITHUB_DEPLOYMENT.md`](docs/GITHUB_DEPLOYMENT.md) · [`docs/DEPLOY_RULES_PERMANENT.md`](docs/DEPLOY_RULES_PERMANENT.md) · [`docs/TLS_DNS_CUTOVER_RUNBOOK.md`](docs/TLS_DNS_CUTOVER_RUNBOOK.md)
- **Modules & Security:** [`docs/PARTNER_PORTAL_RUNBOOK.md`](docs/PARTNER_PORTAL_RUNBOOK.md) · [`docs/3cx-cdr-integration.md`](docs/3cx-cdr-integration.md) · [`docs/SECURITY.md`](docs/SECURITY.md) · [`docs/WHOLE_APPLICATION_SECURITY_ASSESSMENT.md`](docs/WHOLE_APPLICATION_SECURITY_ASSESSMENT.md) · [`technician-app/README.md`](technician-app/README.md)
