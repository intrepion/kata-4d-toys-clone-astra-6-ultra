# Four-Dimensional Toybox authored coverage

Run `npm run coverage:report` from the repository root. The scope is unchanged:
authored runtime TypeScript, excluding test files and declarations.

The expanded suite measures 794/794 lines and 313/322 branches (97.20%).
It tests exact- and near-degenerate geometry, deterministic contact and
locking, selected controls, lost pointer capture, failed mesh recovery,
and ignored stale animation frames. This coverage uses jsdom and targeted
WebGL/audio stand-ins. The existing real-browser tests are separate.

Nine defensive alternatives remain in the denominator: redundant first
extent check after vertex deduplication; unused default note frequency;
locked-object recheck inside confinement after callers filter; missing view
on removal and during camera framing; absent controls on camera reset;
missing bounds after successful computation; and disposal of a material
array (current meshes are constructed with one material each).
