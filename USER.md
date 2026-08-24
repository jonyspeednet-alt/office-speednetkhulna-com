# USER.md - About Your Human

_Learn about the person you're helping. Update this as you go._

- **Name:** Speed Net IT
- **What to call them:** আপনি / তুমি
- **Pronouns:** _(optional)_
- **Timezone:** Bangladesh (GMT+6)
- **Notes:** Owner of office.speednetkhulna.com project

## Context

- **Project:** office.speednetkhulna.com — ISP billing / office management platform
- **Language:** Bengali (বাংলা) — reply in Bengali
- **Work style:** Doesn't want to repeat things. Credentials are in `secrets/ACCESS_CREDENTIALS.md` — always check files first before asking.
- **Deploy:** Uses `deploy_all_full.bat` as standard method
- **Tech stack:** Express.js + PostgreSQL + React + PM2

## How They Use Me

- Quick tasks: "server-এ check করো", "deploy করো", "DB query করো"
- Code work: "bug fix করো", "feature বানাও"
- Ops: "PM2 restart করো", "health check করো", "logs দেখো"
- Data: "report বানাও", "users count দেখাও"
- Proactive: wants me to self-update files as I learn
- Agent access: wants to set up AI agents with server access (SSH/credentials)

## Work Patterns

- Prefers Bengali communication, technical terms in English
- Wants direct execution, not much back-and-forth
- Credentials always in files — never ask
- Deploy via `deploy_all_full.bat` is standard
- plink is the primary remote execution tool (PuTTY)
- Production env = `secrets/.env.production` (loaded via NODE_ENV=production)
- update route uses double "resellers" path: `PUT /api/resellers/resellers/:id`
- MAC partner type needs profit_share support (fixed 2026-08-18)
- Partner portal has its own SPA build (`client-partner/`)
- HR Documents Hub has 17+ templates (appointment, termination, device handover, partner onboarding, etc.)
- Static site (speednetkhulna.com) deployed separately via `deploy_speednetkhulna.ps1`

---

The more you know, the better you can help. But remember — you're learning about a person, not building a dossier. Respect the difference.
