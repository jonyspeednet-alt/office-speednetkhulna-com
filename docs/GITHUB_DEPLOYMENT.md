# GitHub deployment

Pushes to `main` and manual runs of **CI/CD Deploy** validate the exact commit, run backend security regression tests, audit production dependencies, and build both frontends. Pull requests validate without deploying. The tracked-file secrets guard must pass before deployment.

The deploy job restores the verified frontend artifacts and uses `ops/github-deploy.cjs`. Repository secrets required: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PASSWORD`, `DEPLOY_HOST_FINGERPRINT`, `DEPLOY_ROOT`, and `DEPLOY_PORT`. The host fingerprint must use the `SHA256:` form and be verified independently; credentials belong only in encrypted Actions secrets.

The server must already have its production environment, Node >=22.12, npm, PM2, rsync and the existing two API workers. The deployment backs up application code, dependencies and both frontend builds while preserving environment files and runtime directories. It applies the compatible reconciliation migration, reloads the API workers and checks their readiness and the public HTTPS application. A failed deployment restores previous application files. Compatible schema extensions remain applied.

Deployment commands write a private log on the server. GitHub receives only fixed progress stages and success/failure. The workflow timeout is 25 minutes and its remote execution timeout is 20 minutes.

Disable the legacy GitHub push webhook when switching to Actions deployment so one push has one deployment controller. The deployment script also shares the existing deployment lock.

The previous workflow used Node 20, audited only the office frontend and had no deployment job. The last observed run failed its frontend dependency audit before the build. The office frontend now uses the patched official SheetJS distribution and updated compatible Axios dependencies; the high-severity audit gate remains enabled.
