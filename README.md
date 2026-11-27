# Channel Partner Billing System - Speed Net Office

**Project:** Channel Partner Billing Standardization  
**Status:** Historical project summary — verify current deployment and phase status before operational use.  
**Production:** Refer to current deployment/runbook documentation; this README is not a live health check.

> **Repository scope:** This repository has grown beyond channel-partner billing into Speed Net Khulna's office operations platform, including workforce, support, reseller/partner finance, assets/stock, procurement and integrations. It is not, by itself, evidence of a complete retail ISP billing, RADIUS provisioning, NOC or fiber-GIS platform.

## Future Digital ISP Architecture

- **[Future-Ready Digital ISP — Gap Analysis](docs/FUTURE_DIGITAL_ISP_GAP_ANALYSIS.md)** — evidence-based current-state assessment, capability gaps, target architecture, phased roadmap and first implementation candidate.
- The assessment is based on source/docs at commit `747c9c8ce3c6dbc865664e8f8a241532a76f1295` (2026-11-27). It does not replace production verification.

---

## 🎯 Quick Start

### For Developers
```bash
git clone <repository-url>
cd server
npm install
npm run dev
```

### For Production
Use the current operational runbooks. Do not copy server addresses, credentials or environment values into source control or chat.

---

## 📚 Documentation

### Architecture and operations
- [Future Digital ISP Gap Analysis](docs/FUTURE_DIGITAL_ISP_GAP_ANALYSIS.md)
- [Documentation Index](docs/README.md)
- [IT Assets Management Plan](docs/it-assets-management-plan.md)
- [Partner Portal Runbook](docs/PARTNER_PORTAL_RUNBOOK.md)
- [Database Backup & Restore](docs/DB_BACKUP_RESTORE.md)
- [Incident Playbook](docs/INCIDENT_PLAYBOOK.md)
- [Security](docs/SECURITY.md)

### Channel-partner billing implementation references
- [Recurring Billing Rules Plan](docs/RECURRING_BILLING_RULES_PLAN.md)
- [Retroactive Bandwidth Correction Architecture](docs/RETROACTIVE_BANDWIDTH_CORRECTION_ARCHITECTURE_PLAN.md)

> Older phase/status documents and links may describe a historical implementation snapshot. Confirm the actual deployed commit, database schema and current workflows before using them as operational truth.

---

## Existing platform capabilities (repository-level)

- Office / employee / attendance / leave / approval workflows.
- Reseller and channel-partner user, product, billing and financial reconciliation workflows.
- Partner self-service portal.
- Internet registration intake and support workflows.
- MikroTik-related support/live-status integration.
- Asset, office stock, warranty, repair, movement and procurement workflows.
- Operational integrations and automation documented under `docs/`.

These are repository-level capabilities; their current production availability must be verified independently.

---

## Development workflow

1. Create a feature or documentation branch.
2. Inspect existing code, schema and authorization boundaries.
3. Make a focused change.
4. Run relevant tests and record limitations.
5. Update the corresponding documentation.
6. Open a pull request and deploy only after review/approval.

---

## License

Proprietary - Speed Net IT
