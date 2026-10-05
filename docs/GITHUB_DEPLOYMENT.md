# GitHub deployment

Pushes to `main` and manual runs of **CI/CD Deploy** validate the exact commit, run backend security regression tests, audit production dependencies, and build both frontends. Pull requests validate without deploying. The tracked-file secrets guard must pass before deployment.

After all CI gates pass, the deploy job signs a request with the existing `DEPLOY_WEBHOOK_TOKEN`. The server pulls the exact validated `main` commit. The job waits until the office page reports that commit and the public API is ready. The deployment host accepts its existing signed webhook; GitHub runner SSH access is not required.

The server must already have its production environment, Node >=22.12, npm, PM2, rsync and the existing two API workers. The deployment backs up application code, dependencies and both frontend builds while preserving environment files and runtime directories. It builds both frontends with the validated commit identifier, applies the compatible reconciliation migration, reloads the API workers and checks readiness. A failed deployment restores previous application files. Compatible schema extensions remain applied.

Deployment commands write a private log on the server. GitHub receives a success only after the exact commit identifier appears in the live office page and its API is ready. The workflow timeout is 25 minutes; it waits up to 20 minutes for the server deploy.

The legacy automatic push webhook stays disabled. The validated GitHub Actions job sends the signed push event only after every test, audit and production build has passed. The server deployment script rejects a revision that differs from the validated commit and uses the shared deployment lock.

The previous workflow used Node 20, audited only the office frontend and had no deployment job. The last observed run failed its frontend dependency audit before the build. The office frontend now uses the patched official SheetJS distribution and updated compatible Axios dependencies; the high-severity audit gate remains enabled.
