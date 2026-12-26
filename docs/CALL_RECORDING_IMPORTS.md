# Call Recordings bulk import

**Schema readiness.** The [import API](../server/services/callRecordingImports.js) and [worker](../server/scripts/run-call-recording-imports.js) both use `call_recording_imports`. The tracked [recordings migration](../server/migrations/20261212_call_recordings.sql) creates the recording library. The previously referenced `20261213_call_recording_imports.sql` is absent from the tracked migration set. Fresh-database import readiness is unverified. Verify automatic initialization and a small test import in an isolated environment before enabling imports on a fresh installation. If the schema is missing, address it in the application's idempotent initializer as described in [AGENTS.md](../AGENTS.md).

Install the server dependencies and run `npm run recordings:imports` from the server package as a supervised process on the storage host. The worker requires private connectivity to the Office PostgreSQL database and credentials for the Call Recordings S3 bucket. Use the existing environment loader for database and S3 configuration.

Set `CALL_RECORDINGS_IMPORT_SCRATCH` to an absolute, private directory on the storage volume. Reserve at least 14 GiB of free space for the maximum archive, one audio entry, and the worker's free-space reserve. An advisory lock permits one worker to import at a time. A stopped worker resumes unfinished jobs using their saved entry position.

The upload uses 16 MiB HTTP requests. The limits are 10 GiB compressed per ZIP, 10,000 archive entries, 32 GiB of expanded ZIP data, and 2 GiB per audio file. PostgreSQL records the acknowledged parts and entry outcomes. If the browser loses access to the selected ZIP after a refresh, selecting the same unchanged file resumes the upload. Completed imports release their staged ZIP. The worker expires abandoned uploads and failed archive staging after seven days.

Before production rollout, validate a representative archive against these limits and run a full import over the live private network. Check that progress survives a browser refresh and a worker restart, and compare saved, duplicate, skipped, and failed counts.
