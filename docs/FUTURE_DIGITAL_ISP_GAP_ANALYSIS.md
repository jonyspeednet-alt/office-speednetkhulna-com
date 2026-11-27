# Future-Ready Digital ISP — Repository Gap Analysis

**Assessment date:** 2026-11-27  
**Repository:** `jonyspeednet-alt/office-speednetkhulna-com`  
**Assessed branch:** `main` at `747c9c8ce3c6dbc865664e8f8a241532a76f1295`  
**Purpose:** Compare the current Speed Net Khulna Office Management System with a future-ready, end-to-end Digital ISP operating model. This is an evidence-based architecture assessment, not a claim that every proposed capability is approved or funded.

---

## 1. Executive assessment

The repository is already a substantial internal operations platform. It contains employee/office workflows, reseller and channel-partner billing operations, a partner portal, support-ticket workflows, MikroTik-related support tooling, Maxim data synchronization, asset/stock management, procurement, audit/security controls, and operational backup/deployment documentation.

**It is not currently evidenced as a complete ISP core billing/provisioning platform.** In particular, the code inspected does not establish a unified retail subscriber lifecycle, a general-purpose recurring customer billing ledger, payment-gateway settlement/reconciliation, automated service provisioning/deprovisioning, a network-wide NOC/telemetry platform, GIS-based fiber plant management, or an integrated network-equipment warehouse with technician custody.

The correct strategy is therefore **evolve and integrate, not rewrite**. Keep the office ERP and its proven workflows. Define clear bounded modules and integration contracts for ISP-core capabilities. Avoid duplicating functions already owned by a dedicated billing/RADIUS/OLT platform.

### Overall capability snapshot

| Domain | Repository evidence | Assessment |
|---|---|---|
| Office / workforce operations | Employee, attendance, leave, approvals, roles, permissions, office work and reports | Exists; broad |
| Reseller / channel-partner operations | Reseller billing, partner users, products, commissions, advances, reconciliation and partner portal | Exists; substantial |
| Retail subscriber CRM / lifecycle | Internet registration and network-customer references in support workflows | Partial; full lifecycle not established |
| Retail recurring billing and collection | Reseller bandwidth billing and channel-partner collection logic exist; retail customer billing engine not established | Partial / ownership unclear |
| Payment gateway and settlement | Financial records/reconciliation exist; payment-provider webhook and settlement ingestion not established by this audit | Gap / verify integrations |
| Network support and device interaction | MikroTik API client, live status, support router flows, sync jobs | Partial; support-oriented |
| Network provisioning / RADIUS / OLT | No end-to-end provisioning, RADIUS policy engine, OLT/ONU management workflow established | Gap |
| Support / field service | Tickets, technician scope, route visits, verification, 3CX CDR integration, WhatsApp queue | Exists; extend for field operations |
| IT asset / office stock | Asset register, desk/location, movement, warranty, issue, repair, replacement, stock | Exists; office-IT scope |
| Network inventory / stores | Procurement POs and generic stock-related UI exist; network serial/quantity stock custody and technician issue/return are not proven end-to-end | Partial / gap |
| Fiber plant / GIS | No GIS, cable/duct/pole/splitter/ODF/port topology module found in reviewed tree | Gap |
| Business intelligence | Admin dashboards, reports, billing reports and asset summaries | Partial; no unified profitability/operational intelligence layer established |
| Security / resilience | Permission controls, audit/security tests, backup/WAL/PITR and incident docs | Exists; continuous verification required |
| Automation / integration | Cron jobs, Maxim sync, WhatsApp worker, 3CX CDR, MikroTik sync | Exists; integration framework not unified |
| AI / predictive operations | No production predictive model or AI decision engine established | Future capability |

**Confidence key**
- **Exists:** visible implementation evidence in repository routes/controllers/UI/tests/docs.
- **Partial:** related components exist, but complete business capability or end-to-end integration is not established.
- **Gap:** no implementation evidence found in the inspected repository tree and targeted files. This is not proof that no external vendor/system provides it.
- **Future:** deliberate later capability, not a current requirement.

---

## 2. What is already present (verified evidence)

### 2.1 Office and workforce platform

Evidence includes employee, attendance, leave, approvals, roles, permissions, office-work, phone-directory, procurement, reports, and supporting routes/controllers under `client/src/pages`, `server/routes`, and `server/controllers`. The repository also includes a biometric attendance migration (`server/migrations/20261118_attendance_biometric_module.sql`).

**Implication:** This is a real operational foundation. Do not replace it with a new ERP. Future ISP modules should use the existing identity, permission, audit, branch/office and reporting conventions where technically appropriate.

### 2.2 Reseller and channel-partner financial workflows

Evidence:
- `server/controllers/reseller/*`
- `server/routes/resellerRoutes.js`
- `server/routes/channelPartnerRoutes.js`
- `server/routes/channelPartnerBillingRoutes.js`
- `server/utilities/billingReconciliation.js`
- `server/utilities/partnerAdvanceManager.js`
- `server/cron/reconciliationCron.js`
- `client-partner/src/pages/*`

The code includes reseller bandwidth/real-IP recurring charge calculations, billing rules, partner user/product workflows, payments, commission/advance handling, reconciliation and a separate partner-facing SPA. The root README describes commission realization, deferred amounts, advances, reconciliation approval/locking and audit trail; however, its “80% / Phase 5 pending” status may be stale and should not be treated as a current deployment certification.

**Important distinction:** Reseller/channel-partner financial settlement is not equivalent to a full retail subscriber billing platform. Do not label it as such.

### 2.3 Subscriber-related intake and network support

Evidence:
- `client/src/pages/InternetRegistration.jsx`
- `server/routes/internetRegistrationRoutes.js`
- `server/controllers/internetRegistrationController.js`
- `server/controllers/supportController.js`
- `server/services/routerosApiClient.js`
- `server/services/mikrotikLiveStatusService.js`
- `server/cron/mikrotikSupportSyncCron.js`

Support code queries a `network_customers` data set and includes PPPoE username, package profile, service, remote address, disabled/online state and sync timestamps. MikroTik-related code is present for support/live-status operations.

**Limit:** This establishes support-side network visibility and customer intake, not a complete source-of-truth subscriber registry or fully automated activation/suspension/reactivation workflow.

### 2.4 Support and field operations

Evidence includes support tickets, status transitions, SLA constants, technician scoping, office scoping, comments, customer verification, route visits, support reports, router support and WhatsApp job queuing. `docs/3cx-cdr-integration.md` documents a 3CX CDR receiver that is disabled by default and designed for private-network access.

**Implication:** This can become the operational workflow layer for installation, fault, maintenance and customer-impact work, but job dispatch, technician stock custody, field completion evidence and SLA analytics need explicit end-to-end verification.

### 2.5 Assets, stock and procurement

Evidence:
- `client/src/pages/AssetManagementV2.jsx`
- `client/src/pages/asset-management/v2/*`
- `client/src/hooks/useAssetData.js`
- `client/src/services/assetService.js`
- `server/controllers/assetManagementController.js`
- `server/routes/assetManagementRoutes.js`
- `client/src/pages/CreatePO.jsx`, `ViewPOs.jsx`
- `server/controllers/procurementController.js`, `server/routes/procurementRoutes.js`
- `docs/it-assets-management-plan.md`

The asset module covers offices/desks, assets, stock items, movements/history, warranties, issues, repairs, replacements and reporting. The documented scope is four offices and office IT assets. Procurement exposes purchase-order list/create/detail/status workflows.

**Limit:** Office asset tracking is not yet proof of an ISP network warehouse system. A network store needs item catalogues, serial-level tracking for devices, quantity/batch tracking for consumables, store locations, approvals, goods receipt, issue/return, transfers, technician custody, consumption against jobs and stock ledger reconciliation.

### 2.6 Integration, automation and operational resilience

Evidence includes:
- Maxim sync worker/controller/cron and monthly snapshots.
- MikroTik support sync cron and RouterOS API client.
- WhatsApp worker queue and notification service.
- 3CX CDR integration documentation.
- `docs/DB_BACKUP_RESTORE.md`, `docs/INCIDENT_PLAYBOOK.md`, security audits and workflow QA docs.

The Maxim sync implementation documents a browser/session-based data extraction path rather than a supported vendor API. Treat it as a brittle external dependency: monitor it, retain provenance, and do not make it the only authoritative financial record.

Backup documentation describes daily PostgreSQL dumps, file backups and WAL archiving/PITR. These are documented operational controls; this assessment did not independently log into production to test restore success.

---

## 3. Detailed gap matrix and target design

### A. Subscriber and customer lifecycle

**Current:** Internet registration intake exists; support uses network customer records and PPPoE-related attributes.  
**Missing / unverified:**
- Canonical subscriber/account master with immutable customer/account IDs.
- Multiple service connections per customer and household/business hierarchy.
- Application → feasibility → quotation → installation → activation → suspension → reconnection → termination state machine.
- Installation appointment, technician assignment, ONT/ONU serial and optical readings.
- Customer self-service portal/app and customer-facing service status.
- Consent, KYC/document retention policy, data access and retention controls.

**Target:** A subscriber domain with a stable customer ID, service ID, address/location, package, billing profile, network identity, lifecycle state and full audit history. External billing/RADIUS platform may remain system of record; office system should consume a documented API/event feed rather than create a conflicting duplicate.

### B. Billing, payments and financial truth

**Current:** Reseller bandwidth billing, partner commissions, partner advances, payment records, financial locks and monthly reconciliation are present. Maxim sync imports external snapshots.  
**Missing / unverified:**
- Retail subscriber invoice generation and recurring billing lifecycle.
- Proration, arrears, partial payment, advance balance, credit/debit note and write-off policy for retail accounts.
- Payment gateway/mobile financial service callbacks with signature verification and idempotency.
- Bank/MFS settlement-file ingestion and transaction-to-invoice matching.
- Refund/reversal/dispute workflow and immutable financial event ledger.
- Revenue recognition and customer-level aging / collection effectiveness.

**Target:** One canonical financial event ledger with provider transaction ID, invoice/account reference, amount, currency, event type, event time, source, idempotency key, reconciliation state and reversal linkage. Keep payment initiation separate from settlement confirmation. Build an exception queue for unmatched, duplicate, short-paid, overpaid and reversed transactions.

**Boundary:** First identify which system currently owns retail invoices, balances, payment receipts and service suspension decisions. Integrate that system before designing a replacement billing engine.

### C. Network operations / NOC

**Current:** MikroTik API and support-oriented live status/sync functions are present.  
**Missing / unverified:**
- Central inventory of routers, switches, OLTs, ONUs, links, interfaces and firmware.
- Polling/streaming telemetry (SNMP, syslog, streaming telemetry, ICMP, API) with retention and alerting.
- Topology and dependency mapping from upstream → core → distribution → OLT/PON → customer.
- Capacity, utilization, packet loss, latency, CPU/memory, optical power and interface error dashboards.
- Incident correlation, maintenance windows, change management and alert deduplication.
- NOC wallboard and on-call escalation policy.

**Target:** Introduce a read-only observability layer first. Collect telemetry and normalize device/site/interface identifiers. Add alert routing and incident correlation only after monitoring quality and ownership are reliable. Do not allow an AI agent to change router configuration in the initial phases.

### D. Network provisioning and access control

**Current:** Support can inspect MikroTik/PPPoE-related state; a complete provisioning service was not established in this audit.  
**Missing / unverified:**
- RADIUS/AAA integration and policy lifecycle.
- Automated PPPoE/Hotspot account creation, package change, speed profile update, suspend/resume and terminate.
- OLT/ONU provisioning, VLAN/service-port assignment and optical registration.
- Safe desired-state workflow, approval, retries, rollback and configuration audit.
- Reconciliation between billing status and actual network access state.

**Target:** A provisioning orchestrator with adapters for the existing billing platform, RADIUS and vendor devices. Use a durable job queue, idempotent commands, precondition checks, approval gates for risky actions, retry limits and a human-readable execution log. Billing should publish a desired service state; network adapters execute and report actual state.

### E. Fiber plant, GIS and physical network

**Current:** Office/desk location tracking exists; no ISP fiber-plant GIS implementation was found in the reviewed tree.  
**Missing:**
- GIS map of routes, poles, ducts, handholes, closures, splitters, ODFs, ports and customer drops.
- Fiber cable core allocation and splice/termination records.
- PON tree / splitter hierarchy and port occupancy.
- As-built records, route length, ownership/lease, maintenance history and outage impact.
- Field survey, photo/GPS evidence and map revision approval.

**Target:** Start with a normalized asset/topology model and map view. Model physical objects and connectivity separately. Every cable/core/port should have a traceable endpoint and lifecycle state. Avoid starting with a pretty map before the underlying connectivity and asset IDs are reliable.

### F. Network store, inventory and technician custody

**Current:** Office IT asset/stock module and procurement POs exist. The current documented asset scope is office equipment.  
**Missing / unverified for ISP operations:**
- Central Store + Branch Store location hierarchy for network equipment and consumables.
- Serial-wise tracking for ONUs, routers, switches, SFPs and other serialized devices.
- Quantity/batch tracking for drop cable, patch cord, connectors, clamps, fasteners and other consumables.
- Goods receipt / supplier delivery verification and purchase-to-stock reconciliation.
- Item/quantity-specific approval policy and stock transfer.
- Technician custody stock: issue to technician, return, transfer, job consumption, damaged/lost item and reconciliation.
- Minimum/maximum levels, reorder suggestions and reserved stock for planned jobs.
- Link equipment consumption to customer installation/repair ticket and asset lifecycle.

**Target:** Build a dedicated network inventory ledger, not a loose extension of office desk assets. Recommended entities: `inventory_items`, `inventory_locations`, `inventory_serial_units`, `inventory_lots`, `stock_movements`, `stock_requests`, `stock_request_approvals`, `goods_receipts`, `technician_custody`, `job_material_usage`. Every stock balance must be derivable from immutable movements; avoid direct balance edits.

### G. Workforce, field service and customer experience

**Current:** HR/attendance/leave, support tickets, route visits, technician scoping, ticket comments, verification and communications exist.  
**Missing / unverified:**
- Installation/repair work-order lifecycle distinct from support ticket status.
- Dispatch board, skills/territory scheduling and workload balancing.
- Technician mobile offline mode, GPS/photo/reading evidence and customer sign-off.
- Job material reservation/consumption linked to inventory.
- Customer notifications with delivery status and preference management.
- Customer complaint recurrence and first-time-fix analytics.

**Target:** Reuse the existing support/employee identity foundation, but define explicit work orders and field-job events. A ticket may create one or more jobs; a job may consume stock and update the network asset/service record.

### H. Business intelligence and decision intelligence

**Current:** Admin dashboards, reports, partner financial summaries, support reports and asset summaries exist.  
**Missing / unverified:**
- Unified data model across subscriber, invoice, payment, network, ticket, job, inventory and procurement.
- Customer/service-level gross margin and cost-to-serve.
- Revenue leakage detection (active network service with unpaid/absent billing, duplicate credits, missed invoices).
- Churn, collection efficiency, outage impact, repeat-fault and technician productivity analytics.
- Capacity forecasting and capex prioritization.
- Metric definitions, data freshness indicators and source lineage.

**Target:** Build a read-only reporting/analytics layer after source systems are mapped. Each KPI must define formula, owner, source, refresh interval and known exclusions. Start with reconciliation and exception reports rather than a generic “AI dashboard”.

### I. Security, governance and resilience

**Current:** Permission middleware, security tests/audits, audit logging, backup/WAL documentation and incident playbooks are present.  
**Needs verification / improvement:**
- Role/branch/store/technician row-level access across every new domain.
- Secret rotation and vendor credential vaulting for network devices and payment integrations.
- MFA for privileged users, break-glass access and privileged action review.
- Restore drills, backup integrity checks, RPO/RTO measurement and disaster-recovery runbooks.
- Data retention, customer privacy, export controls and audit evidence.
- Network command approval and emergency rollback.

**Target:** Apply least privilege, explicit tenant/branch/location scopes, append-only financial/stock audit events, encrypted secrets, structured security review and recurring restore exercises. Never expose router or payment-provider credentials to frontend code or logs.

### J. Automation and AI

**Current:** Scheduled sync/reconciliation, WhatsApp queue, support automation and external-system integration code exist.  
**Future (not a first sprint):**
- Predict ticket volume and identify likely outage clusters.
- Detect unusual payment, inventory and network behavior.
- Recommend stock replenishment and capacity investment.
- Summarize incidents and draft customer notices from verified incident data.
- Assist NOC operators with read-only diagnostics and runbook retrieval.

**Guardrails:** AI must cite source records, show confidence/uncertainty, preserve human approval for financial or network-impacting actions, and log every recommendation/action. No autonomous disconnect, billing adjustment, router configuration or stock write-off until deterministic controls and rollback are proven.

---

## 4. Recommended architecture

### 4.1 Keep the current platform as the operations/ERP core

Retain the existing React + Express + PostgreSQL application for office, workforce, reseller/partner, support, procurement and internal operations. Do not rewrite it solely to pursue “digital ISP” positioning.

### 4.2 Introduce an integration boundary

Create a versioned integration layer for external systems:
- Billing / subscriber platform
- RADIUS / AAA
- MikroTik / RouterOS
- OLT / ONU vendor platforms
- Payment providers / banks / MFS
- Monitoring / telemetry
- 3CX / WhatsApp / SMS

Every integration should define: owner, authentication, data contract, event direction, idempotency, retry policy, timeout, rate limit, failure queue, reconciliation process and audit fields.

### 4.3 Establish canonical identifiers

At minimum, map:
- `customer_id` — person/company
- `service_id` — one active or historical internet service
- `subscriber_ref` — identifier owned by billing/RADIUS platform
- `network_device_id` — managed network device
- `network_asset_id` — physical serialized asset
- `location_id` — office, store, site, cabinet or customer premises
- `work_order_id` — installation/repair/maintenance job
- `invoice_id` and `payment_event_id`
- `stock_movement_id` — immutable inventory movement

Do not assume existing integer IDs can safely become cross-system global IDs. Use explicit mapping tables and stable external references.

### 4.4 Use an event + reconciliation pattern

For cross-system changes:
1. Capture the source event or user intent.
2. Validate and persist it locally with an idempotency key.
3. Queue the external action.
4. Execute with bounded retries.
5. Store the external response and correlation ID.
6. Reconcile desired state vs actual state.
7. Route unresolved mismatches to an exception queue.

This pattern is especially important for payment callbacks, service suspension/reactivation, stock custody and router provisioning.

### 4.5 Avoid premature microservices

The current application is a working modular monolith. Keep new bounded modules in the existing codebase initially if that minimizes operational complexity. Extract a service only when load, security isolation, deployment independence or vendor integration complexity justifies it.

---

## 5. Prioritized roadmap

Priorities below are recommendations, not approved scope. The first work should reduce uncertainty and establish reliable source-of-truth ownership.

| Priority | Workstream | Deliverable | Why / dependency |
|---|---|---|---|
| P0 | Current-state verification | Confirm production modules, retail billing owner, payment providers, RADIUS/OLT vendors, MikroTik coverage and actual store process | Prevent duplicate systems and incorrect architecture |
| P0 | Data & integration inventory | System context map, source-of-truth matrix, API/export contracts, canonical ID map | Foundation for all integrations |
| P1 | Financial reconciliation | Import provider/bank/MFS statements; match to invoice/payment events; exception queue | Measurable leakage reduction without replacing billing |
| P1 | Network inventory ledger | Central + branch stores, serial/quantity items, approval rules, technician custody and job consumption | Operational control with direct stock-loss visibility |
| P1 | Support-to-work-order | Convert tickets/registrations to scheduled field jobs with evidence and material usage | Connect customer issues to technician and inventory outcomes |
| P2 | Network observability | Device/site/interface inventory, read-only telemetry, alerting, topology v1 | Improve outage detection and impact visibility |
| P2 | Subscriber lifecycle integration | Sync customer/service states with billing/RADIUS; reconcile desired vs actual access state | Avoid building a competing billing core |
| P2 | Fiber GIS / topology | Physical plant inventory and traceable connectivity model | Requires accurate site/device/port identifiers |
| P3 | Unified BI | Customer profitability, outage impact, collection, repeat fault, stock and capex KPIs | Depends on trusted data contracts |
| P3 | Predictive / AI assistance | Read-only anomaly and recommendation pilots with human approval | Only after sufficient reliable history |

### Suggested delivery phases

**Phase 0 — Discovery and control (1–2 weeks)**
- Interview finance, support/NOC, field technicians, storekeeper, procurement and management.
- Map current vendor products and identify the actual owner of retail billing, payment, RADIUS and OLT provisioning.
- Verify which code paths are deployed and actively used.
- Capture baseline metrics: unmatched payments, stock variance, repeat tickets, mean time to acknowledge/resolve, service activation time.

**Phase 1 — High-control operations (3–6 weeks)**
- Design and implement network inventory ledger for Central Store, Branch Store and technician custody.
- Add serial-unit vs quantity-item policies, approvals, transfers, returns and job consumption.
- Add audit and reconciliation reports.
- Pilot with one branch and a limited set of items before rollout.

**Phase 2 — Reconciliation and field execution (4–8 weeks)**
- Integrate payment exports/webhooks with idempotent event handling.
- Create financial exception queue and settlement reports.
- Link support tickets to work orders, technicians, evidence and inventory consumption.

**Phase 3 — Network visibility (6–10 weeks)**
- Build device/site inventory and read-only telemetry collection.
- Start with core routers and high-impact links; add alert thresholds and escalation.
- Add topology relationships and customer impact mapping incrementally.

**Phase 4 — Unified intelligence (ongoing)**
- Consolidate trusted events and metrics.
- Add customer-level profitability, outage impact and capacity planning.
- Pilot AI as an analyst/copilot, not an autonomous network operator.

Time ranges are directional planning estimates and depend on team capacity, vendor API access, data quality and production constraints.

---

## 6. First implementation candidate: Network Store Control

This is the strongest near-term extension because the repository already has office asset/stock and procurement patterns, while network inventory and technician custody are not established as complete ISP workflows.

### Scope for the first vertical slice

1. Item catalogue: category, SKU, unit, serialized/quantity mode, criticality and reorder threshold.
2. Locations: Central Store, Branch Store and Technician Custody.
3. Serial register: unique serial/MAC/ONU identifier, model, status and current custodian/location.
4. Quantity ledger: receipts, issues, returns, transfers, adjustments and job consumption.
5. Approval matrix: action + item category + quantity/value thresholds + requester/approver separation.
6. Technician custody: issue stock to a technician, return unused items, record consumed/damaged/lost items.
7. Job linkage: installation/repair ticket or work order reference for every issue/consumption.
8. Reports: on-hand by location, technician-held stock, overdue returns, low stock, serial history and variance.

### Non-negotiable invariants

- Stock balance is calculated from movements; users do not directly overwrite balance.
- Serialized items cannot exist in two locations/custodies at once.
- Every movement has actor, timestamp, source location, destination location, quantity/serials, reason and reference.
- Approval and execution are separate for controlled actions.
- Reversal is a compensating movement, never deletion of history.
- A technician's custody balance must reconcile to their issued, returned, consumed, damaged and lost items.
- A completed job must retain the material usage snapshot even if the stock item is later renamed or archived.

### Explicit exclusions from the first slice

- Do not rebuild customer billing.
- Do not automate router/OLT configuration.
- Do not build a full GIS map.
- Do not introduce AI stock decisions.
- Do not migrate office IT assets into the new network inventory until identifiers and ownership are understood.

---

## 7. Decisions required before implementation

These are unresolved business/technical facts, not assumptions:

1. Which platform is the authoritative source for retail subscriber invoices, balances and payment receipts?
2. Which systems/vendors currently manage RADIUS, PPPoE provisioning and OLT/ONU activation?
3. Which payment channels are actually used (bKash, Nagad, Rocket, bank, cash, gateway), and can they provide webhook or settlement exports?
4. How many physical stores exist today, and which branches should be inventory locations?
5. Which roles can request, approve, issue, receive, transfer and write off stock?
6. Do technicians already carry assigned stock, and how is it reconciled today?
7. Which network devices and links are available through RouterOS API, SNMP, syslog or vendor APIs?
8. Is there an existing fiber map/as-built record, and who maintains it?
9. What are the top three measurable operational losses today: payment mismatch, stock variance, repeat faults, outage duration, activation delay or another issue?

No new billing/provisioning/GIS platform should be committed until these questions have owners and evidence.

---

## 8. Verification plan and audit limitations

This assessment was performed by inspecting the repository tree and targeted source files/docs at the stated `main` commit. It was not a production database audit, live network scan, vendor contract review or full test execution.

Before treating any item as “production complete”:
- Trace frontend page → API service → route → middleware → controller → DB tables.
- Confirm schema initialization/migration behavior in production.
- Inspect authorization scope and audit coverage for each mutation.
- Run the relevant automated tests and add missing integration tests.
- Verify current deployment branch/commit and active feature flags.
- Test backup restore and integration failure/retry behavior in a controlled environment.

**Known documentation caveat:** Root `README.md` contains older channel-partner project status language and references status files that may not exist at the repository root. Do not rely on those links/status labels as current truth without refreshing them.

### Evidence files inspected

- `README.md`
- `docs/README.md`
- `docs/it-assets-management-plan.md`
- `docs/3cx-cdr-integration.md`
- `docs/RECURRING_BILLING_RULES_PLAN.md`
- `docs/RETROACTIVE_BANDWIDTH_CORRECTION_ARCHITECTURE_PLAN.md`
- `docs/DB_BACKUP_RESTORE.md`
- `docs/INCIDENT_PLAYBOOK.md`
- `server/routes/index.js`
- `server/routes/assetManagementRoutes.js`
- `server/routes/channelPartnerRoutes.js`
- `server/routes/channelPartnerBillingRoutes.js`
- `server/routes/procurementRoutes.js`
- `server/routes/supportRoutes.js`
- `server/routes/internetRegistrationRoutes.js`
- `server/controllers/assetManagementController.js`
- `server/controllers/procurementController.js`
- `server/controllers/reseller/service.js`
- `server/services/routerosApiClient.js`
- `server/services/mikrotikLiveStatusService.js`
- `server/controllers/maximSyncController.js`
- `server/utilities/maximSync.js`
- `server/cron/maximSyncCron.js`
- `server/cron/reconciliationCron.js`
- `client/src/pages/AssetManagementV2.jsx`
- `client/src/pages/SupportTickets.jsx`
- `client/src/pages/InternetRegistration.jsx`
- `server/package.json`

---

## 9. Final recommendation

Treat Speed Net's current repository as the **Office Operations + Partner Finance + Support foundation**. The next strategic layer should be **Network Store Control and financial reconciliation**, followed by work-order execution and read-only network observability. Integrate with the existing billing/RADIUS/OLT systems wherever they are already authoritative.

The goal is not to add the largest number of modules. It is to make every customer service, payment, network asset, field job and stock movement traceable to a reliable source record, with discrepancies visible and actionable.
