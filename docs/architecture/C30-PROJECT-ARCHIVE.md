# C30 project archive candidate

Version 1 bounded unsigned envelope contains a complete verified revision snapshot (no legacy gaps), a verified portable report bound to the accepted head, and deterministic adjacent semantic diffs. Import verifies canonical envelope, SHA-256, snapshot/receipt/parent invariants, head identity, embedded report and reproduced diff bytes. Export refuses concurrent changes detected across snapshot/review reads. Inspection is detached and never imports authority or replaces local storage. Explicit restore requires a typed confirmation, a verified complete snapshot, an empty destination history, fresh operation receipts, sufficient quota, a checked reset fence and an atomic compare-and-swap native transaction. Existing accepted history cannot be overwritten. Historical reviews remain detached declarations; the original archive can be reinspected after restart. Existing local restore and recovered-model import remain unchanged. Native clean-clone recovery and CR-06 require actual passing evidence; do not promote readiness before evidence.

## Restore durability correction

The restore transaction writes the verified original unsigned archive into a compatible scoped record in the existing object store, together with the full revision history, fresh receipts and a new reset fence. A pre-existing review/control/archive record blocks restoration. Reopening the saved archive revalidates its original digest, embedded proof and retained revision prefix; review declarations never become local review authority. The scoped deletion inventory includes the archive. Tests exercise a new Chromium process, quota rejection, native abort and rehashed forged semantic differences. These changes require new source-bound CI before certification.

## Acceptance timeout correction

The native snapshot helper had no upgrade/error deadline handling and could open a fresh profile before the application initialized the workspace store. Initialize via the real storage UI, assert the empty state, and reject rather than hang if the store does not exist. Keep the original 150-second test deadline; add explicit operation deadlines and checkpoints to locate failures. CI must confirm recovery.

## Verified local acceptance

C30 accepted on source merge `8ea21e08ca1efcd9a4050a56fde8df0e3572ef26`, identical tree to tested PR merge `cc4e6c7f9d4fd706d0733585a255d1459bcadd6c`. The five PR workflows and 460 runtime tests passed, including the complete clean-clone workflow, native transaction abort and new-process recovery. See `docs/evidence/C30.json`, `docs/evidence/private-install.json` and `docs/reviews/C30.json`. Original unsigned reviews remain detached; C31-C40 release gates remain outstanding.
