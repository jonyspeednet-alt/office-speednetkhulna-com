# GitHub deployment

Pushes to `main` and manual runs of **CI/CD Deploy** validate the exact commit, run backend security regression tests, audit production dependencies, and build both frontends. Pull requests validate without deploying. The tracked-file secrets guard must pass before deployment.

GitHub's existing signed push webhook triggers the server-side deploy. The workflow waits until the office page reports the pushed commit and the public API is ready. The deployment host uses its existing webhook secret; secrets do not leave the server.

The server must already have its production environment, Node >=22.12, npm, PM2, rsync and the existing two API workers. The deployment backs up application code, dependencies and both frontend builds while preserving environment files and runtime directories. It builds both frontends with the validated commit identifier, applies the compatible reconciliation migration, reloads the API workers and checks readiness. A failed deployment restores previous application files. Compatible schema extensions remain applied.

Deployment commands write a private log on the server. GitHub receives a success only after the exact commit identifier appears in the live office page and its API is ready. The workflow timeout is 25 minutes; it waits up to 20 minutes for the server deploy.

The signed push webhook stays enabled as the single deploy trigger. The deployment script rejects a revision that differs from the pushed commit and uses the shared deployment lock. GitHub Actions separately runs tests, audits, builds and live revision verification.

The previous workflow used Node 20, audited only the office frontend and had no deployment job. The last observed run failed its frontend dependency audit before the build. The office frontend now uses the patched official SheetJS distribution and updated compatible Axios dependencies; the high-severity audit gate remains enabled.
