# SpeedNet Khulna — Documentation Index

[![Deploy](https://github.com/jonyspeednet-alt/office-speednetkhulna-com/actions/workflows/deploy.yml/badge.svg)](https://github.com/jonyspeednet-alt/office-speednetkhulna-com/actions/workflows/deploy.yml)

This directory contains architecture, implementation, security, deployment and operational documentation for the Speed Net Khulna Office Management System.

## Application stack

- **Office Frontend (`client/`):** React 18 + Vite 5 + React Query + Bootstrap 5
- **Partner Portal (`client-partner/`):** React 18 + Vite 5 (host-based routing via `server/`)
- **Technician Mobile App (`technician-app/`):** Expo (`~53`) + React Native (`0.79`) + FCM
- **Backend (`server/`):** Node.js (`>=22.12`) + Express 5
- **WhatsApp Worker (`whatsapp-worker/`):** Standalone `whatsapp-web.js` + Puppeteer service
- **Database:** PostgreSQL
- **Deployment:** PM2 (`ecosystem.config.js`) + GitHub Actions (`.github/workflows/deploy.yml`). See the current deployment and incident runbooks; hosting details in older docs may be stale.

## Architecture and roadmap

- [Attendance & Biometric Security Remediation Specification](ATTENDANCE_BIOMETRIC_SECURITY_REMEDIATION_SPEC.md) — implementation and rollout checklist for permission separation, PIN data minimization, and device authentication.

- [PR #63 Review & Next-Agent Tasks](ATTENDANCE_BIOMETRIC_PR63_REVIEW_AND_NEXT_TASKS.md) — source-verified review findings, required fixes, test acceptance criteria and safe rollout boundaries for the Attendance/Biometric remediation.

- [Whole-Application Security Assessment](WHOLE_APPLICATION_SECURITY_ASSESSMENT.md) — consolidated priority matrix, policy decisions, remediation phases, positive controls and production-verification boundaries.
- [Security & Red-Team Audit — Handover Guide](SECURITY_AUDIT_HANDOVER.md) — starting point for continuing RT-01–RT-18, finding priorities, test status and handover checklist.

- [Future-Ready Digital ISP — Gap Analysis](FUTURE_DIGITAL_ISP_GAP_ANALYSIS.md) — current repository evidence, capability matrix, gaps, target architecture, phased roadmap and unresolved decisions.
- [Support Ticket Module — Technical & Operational Audit](SUPPORT_TICKET_MODULE_AUDIT.md) — current ticket workflow, backend enforcement, database model, integrations, confirmed code-path gaps, risk register and recommended implementation order.
- [Support Ticket Module — Red-Team Security Test Specification](SUPPORT_TICKET_REDACT_TEST_SPEC.md) — isolated negative tests for attachment access, technician-team authorization, branch isolation, SMS logs and privacy boundaries.
- [IT Assets Management Plan](it-assets-management-plan.md) — office IT asset and stock scope.
- [Recurring Billing Rules Plan](RECURRING_BILLING_RULES_PLAN.md)
- [Retroactive Bandwidth Correction Architecture](RETROACTIVE_BANDWIDTH_CORRECTION_ARCHITECTURE_PLAN.md)

## Operations and reliability

- [Database Backup & Restore](DB_BACKUP_RESTORE.md)
- [Incident Playbook](INCIDENT_PLAYBOOK.md)
- [Partner Portal Runbook](PARTNER_PORTAL_RUNBOOK.md)
- [3CX CDR Integration](3cx-cdr-integration.md)
- [Security](SECURITY.md)

## Deployment and environment

- [GitHub Deployment — manual only](GITHUB_DEPLOYMENT.md)
- [GitHub Auto Deploy — retired](GITHUB_AUTO_DEPLOY.md)
- [Deployment Rules](DEPLOY_RULES_PERMANENT.md)
- [Environment Setup](SETUP_ENV.md)
- [TLS / DNS Cutover Runbook](TLS_DNS_CUTOVER_RUNBOOK.md)

## Security & Red-Team Audits

- [2026-12-01 Security Red-Team Audit](security/SECURITY_RED_TEAM_AUDIT_2026-12-01.md) — full-stack security red-team audit deliverables ([Executive Summary](security/EXECUTIVE_SECURITY_SUMMARY.md), [API Authorization](security/API_AUTHORIZATION_AUDIT.md), [External Attack Surface](security/EXTERNAL_ATTACK_SURFACE.md), [VPS Infrastructure](security/VPS_INFRASTRUCTURE_AUDIT.md), [Remediation Roadmap](security/SECURITY_REMEDIATION_ROADMAP.md), [Regression Test Plan](security/SECURITY_REGRESSION_TEST_PLAN.md))
- [Whole-Application Security Assessment](WHOLE_APPLICATION_SECURITY_ASSESSMENT.md) — consolidated priority matrix, policy decisions, remediation phases, positive controls and production-verification boundaries
- [Security & Red-Team Audit — Handover Guide](SECURITY_AUDIT_HANDOVER.md) — starting point for continuing RT-01–RT-18, finding priorities, test status and handover checklist
- [Security](SECURITY.md)

## Assessment notes

Documentation can describe historical plans or a previous deployment snapshot. For production decisions, verify the current deployed commit, database schema, feature flags, credentials and external-system ownership. The Future Digital ISP gap analysis is a repository inspection, not a live production or network audit.

> Last reviewed: 2026-12-02
