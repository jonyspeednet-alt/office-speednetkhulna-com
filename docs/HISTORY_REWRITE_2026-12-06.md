# History rewrite — 2026-12-06

## What was removed from history
| Blob | Size | Removed from |
|---|---|---|
| `office_db_20261028_023001.dump` | 68.1 MB | all branches (added 059485e, 2026-11-01) |
| `SpeedNet-Content-Studio-Source/SpeedNet-Content-Studio/worker/index.js` | 12.2 MB | all branches (added 38a519c) |
| `ops/plink.exe`, `ops/pscp.exe`, `.deploy_tmp/server_bundle.tgz`, `audit_logs_2000.txt` | ~3.0 MB | history only (already absent from HEAD) |

`git filter-repo --strip-blobs-with-ids` on a mirror clone; all 18 branches force-pushed with
`--force-with-lease`. No tags existed. PR #76 (tree removal) merged first, so HEAD content is unchanged.

## Result
- Fresh clone: **89 MB -> 15 MB**
- Working tree: 809 files, byte-identical except the removed paths
- Commit count: 737 on `main` (all commits kept, every SHA rewritten)

## Still to do (owner action)
1. **GitHub repo size** still reports 87 MB. `refs/pull/*` are read-only and 34 closed PRs still
   pin the old commits. Only GitHub Support can GC those. Ticket template:
   > We rewrote history with git filter-repo to remove a 68 MB database dump
   > (blob 437e9efec80bd77c83208fe941c00eab0abcbec0) and now every branch is clean.
   > Fresh clones are 15 MB, but Settings reports 87 MB because refs/pull/* still
   > reference the old commits and are read-only. Please run GC / clear the cache.
2. **Everyone must re-clone.** Old clones still contain the dump and will re-introduce it on push.
3. **Rotate credentials** that may have been in the dump (DB password, API keys).

## Recovery
Full pre-rewrite mirror kept locally at `/tmp/mirror-backup` (89 MB, all 18 original branches at
their old SHAs). Not pushed to GitHub — that would undo the cleanup.
