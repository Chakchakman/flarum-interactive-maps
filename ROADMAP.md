# Interactive Maps — Roadmap

Status: working plan, agreed 2026-10-20. Versions are milestones, not release dates.
**Rule:** no release is tagged until its acceptance checks pass on Flarum 2.x. No schema migrations without a database backup.

## Candidate 1.0 — 2026-12-12

| Milestone | Scope in the candidate |
| --- | --- |
| 0.4 | Ruler, spell area previews and persistent labeled markers |
| 0.5 | Layer editor with rectangles, color, order and publication |
| 0.6 | Masked uploaded backgrounds, hidden tokens, token condition labels and post-based visibility |
| 0.7 | Named sessions with pause/resume and a per-post acting GM. Flarum discussion and Tags visibility still applies. |
| 1.0 | Integrated package, Flarum regression tests and upgrade rehearsal. [Owner acceptance matrix](docs/QA-v1.0.md) |

Player moves can be immediate or moderator-approved per map. Mobile board navigation supports pan and pinch in gesture mode. The provisional presence indicator remains a follow-up. The owner will review the integrated build before publishing v1.0.0. [Version history](CHANGELOG.md)

### Editor follow-up for owner review · 2026-12-15

Readers can combine up to 16 spell figures in a private preview. Map editors can publish that preview, edit saved groups and draw freehand layers with undo, redo and a stroke eraser. The same map shares published art across its posts. No additional migration is required. Manual acceptance is pending.

The catalog now opens one creation dialog from the header and a single plus centered below the newest card at the end of the list. Each card has a separate delete control with confirmation.

The editor uses separate dialogs for background replacement and token creation. The token form follows the map creation layout and includes optional owner selection. Marker size and position are editable. Fog guidance reflects the availability of an uploaded background. The upload dialogs accept pasted images directly and leave ordinary text paste intact. These changes use the existing scene data.

The test branch after RC1 adds drag selection for fog and overlays, direct editing of names, and shared 90° rotation with automatic fit. The [acceptance checklist](docs/QA-v1.0.md) covers these separately from the original RC1.

## Release preparation snapshot — 2026-12-04

The owner passed the supplied Alpha.7 picker/composer/owner-search, presentation and player-permission checks on code `28bff5e`. Grid schema upgrade completed after a fresh backup. Automatic baseline: 43 JS tests, 14 browser scenarios and PHP/CI checks on `ca60b9e`; explicit GM grants, core private/hidden scopes, custom extension scopers and multiple embeds passed automatically. This is lab acceptance of the named scenarios, not release/merge authorization.

| Order | Work | Completion evidence |
| --- | --- | --- |
| 1 | Accept the build with attachment presentation and image uploads | Target `5172ff5` in [draft PR #19](https://github.com/Chakchakman/flarum-interactive-maps/pull/19): 68 JS tests and 34 browser scenarios passed. [Populated-forum rehearsal](https://github.com/Chakchakman/flarum-interactive-maps/actions/runs/46908588500/job/143557476141) passed for `494b41d → 5172ff5`. The December 2 lab log records `5172ff5` after a verified backup from `494b41d`. [Check the actual HEAD before any local action](docs/UPGRADE-embed-upload.md). The player verified the first post, formatting, a saved reply, zoom and persisted token movement. [Two-account CI](https://github.com/Chakchakman/flarum-interactive-maps/pull/20) passed all four layouts and detach on a separate reply, preserving the original link and private uploads. Staff menu and upload checks on the owner’s lab are pending. |
| 2 | Finish v0.3 release review | Owner checks completed on e917eaa. [Clean installation from a CI archive with Tags 2.0.2 and the core XSLT fallback](https://github.com/Chakchakman/flarum-interactive-maps/actions/runs/47416983349/job/145335493336) passed. Its 48 runtime files match the 5172ff5 build. Other installed privacy integrations, new-feature acceptance and the final approved package still need review. The owner decides release and merge. |
| 3 | Agree remaining v0.3 scope | Presence remains provisional; synchronization/conflicts are already implemented and owner-tested |
| 4 | Later milestones | v0.4 measurement/markers; v0.5 editor/layers (local background upload pulled forward); v0.6 fog of war; v0.7 sessions |

**Description maintenance:** for every minor version (0.1, 0.2, 0.3 and onward), refresh the main README description, features, limitations and verification/release statuses before preparing the version review. Owner instruction, 2026-10-27.

Zoom/pan were pulled forward and are implemented in both contexts; do not schedule their initial implementation again. Token circles, user avatars, owner autocomplete and grid styles are implemented and owner-tested, not future features. The 2026-10-27 owner instruction authorizes the first focused v0.3 synchronization step, below; it does not authorize release/merge.

Release preparation checklist: [RELEASE-CHECKLIST](docs/RELEASE-CHECKLIST.md). Owner authorized progress toward the final release and a performance audit on 2026-10-27. `feature/sync-performance` (`acabf2c`) eliminates redundant scoped reads and idle redraws without schema or UX changes. Cumulative `fix/build-dependency-audit` source `e917eaa` includes this optimization and fast-uri 3.1.9: 61 JS / 23 browser, PHP/Windows and npm/Composer audits passed, both CI workflows succeeded. Owner accepted e917eaa; [commands and QA](docs/QA-v0.3-performance.md). Acceptance of later presentation/upload features is separate. New milestones remain separately reviewable; final release/merge approval and owner acceptance still apply.

The sections below retain the scope and status recorded at earlier milestones. Use the current priorities and project log for installation decisions.

## Historical stage 1 — Reliability of the first public release

| Version | Scope | Release gate |
| --- | --- | --- |
| v0.1.0-beta.2 | Restore map creation/opening, stable API errors, protect existing map data | Repeat create → open → reload → list tests; guest endpoints return 401; zero PHP fatal errors |
| v0.1.0-beta.3 | Token movement and ownership | Ten rapid movements retain final location after reload; token ownership enforced server-side |
| v0.1.0-beta.4 | Grid geometry and UI responsiveness | Square/portrait/landscape backgrounds; precise snap; settings persist without jump-back |
| v0.1.0-beta.5 | Safe map management | Admin-only edit/delete with confirmation; delete test map and related tokens; members denied |
| v0.1.0-beta.6 | Performance | Browser/DB/PHP baseline; eliminate unnecessary requests and image-loading bottlenecks; no regression |
| v0.1.0-beta.7 | Flarum 2 API compatibility and quality | Migrate responses to appropriate JSON:API conventions, tests and Floxum re-audit |
| v0.1.0-rc.1 | Release candidate | Feature freeze; installation/upgrade/security regression checklist |
| v0.1.0 | First stable public release | RC accepted on clean Flarum installation; documented rollback path |

### Target product experience (agreed 2026-10-20)

**Staff-only map library, gameplay inside discussion posts.** The /maps catalog is not the players' destination. Admins and authorized moderators/game masters manage maps in a staff-facing control panel. Players see embedded interactive maps inside the discussion posts they are permitted to view, and can move only their own assigned tokens. See [PRODUCT-VISION.md](docs/PRODUCT-VISION.md) for the permissions and implementation design.

### Preferred in-post attachment workflow (agreed 2026-10-23)

- Staff creates a map in the private library, then chooses **«Прикрепить карту»** from the menu of an **existing, editable post**; optionally copies a safe numeric marker from the map's **«Экспорт»** button and pastes it into that dialog.
- The attachment is a protected **database association**, not content injected into a BBCode post or an arbitrary iframe. This means prose can be edited independently, and **«Открепить карту»** never deletes the reusable map or its tokens.
- The menu action must remain invisible to ordinary players, while the API enforces permissions even for forged requests. Keep multiple-embed, hidden/private post and role regression tests.
- **Decision:** do **not** prioritize automatic BBCode/formatter parsing of map references inside the text of posts; user prefers the separate map-linking action. Next improvements should focus on polishing that flow, e.g. map picker/search in the attach dialog, not rewriting Flarum's composer.

### Future features (provisional)

- **v0.2.0:** **priority feature — embed interactive maps in discussion posts**, staff-only map catalog and configurable manage/embed permissions, server-validated per-post/per-discussion visibility, player move-own-token inside the post. This supersedes the earlier v0.7 embedding schedule.
- **v0.3.0:** multi-client token sync; collision/conflict handling and presence.
- **v0.4.0:** measurement tools and map markers; pan/zoom in the editor and posts were pulled forward and are implemented.
- **v0.5.0:** map editor, overlays and layers; local background upload was pulled forward by the owner.
- **v0.6.0:** fog of war, hidden tokens, visibility and conditions.
- **v0.7.0:** more advanced game sessions, scoped GM assignments and other Flarum integrations.
- **v1.0.0:** mature documentation, compatibility tests, release/upgrade guarantee.

### Map zoom and navigation — both contexts (v0.4.0; may be pulled forward after v0.2 player movement)

**Agreed UX (2026-10-23): a bounded viewport and a zoom slider, not +/- buttons.**

- **In-post board:** the map is displayed inside a consistently sized, responsive viewport, never expanding the discussion post to the image's native dimensions. Target design: width limited to the post content column, desktop maximum height around 420–500px, mobile around 260–320px; finalized values to be tuned in Flarum browser tests. The full map fits inside the viewport by default without cropping or distortion, including portrait, landscape and square backgrounds.
- **Zoom control:** one visible horizontal range slider with a percent readout and a clearly labeled **Fit / Reset** action; no primary `+` / `−` buttons. Start with a candidate 50–300% range relative to the image's *fit-to-viewport* scale; evaluate range/step with real maps. At 100%, the whole map fits; smaller scales center the map in the same viewport rather than shrinking its container.
- **Pan:** at larger-than-fit scales, pan *within the clipped viewport* by dragging an empty area, never by scrolling the whole discussion or resizing the post. Constrain panning to avoid losing the map completely outside the window; center maps smaller than the viewport.
- **Map editor:** same slider and clipped viewport logic, but allow a larger canvas or optional fullscreen workspace later; map editing controls remain separate from viewport navigation.
- **Token interactions:** dragging an owned token moves that token; dragging a free/background area pans. Mouse wheel should continue scrolling the forum normally (do not hijack it for zoom). On touchscreens, support panning and pinch-to-zoom without blocking normal vertical page scrolling when outside the map.
- **Geometry and persistence:** background image, SVG grid and every token share the *same transform* so cells and tokens align at every scale. Convert pointer coordinates back through the inverse transform when saving token positions; viewport zoom and offset are client-only, with no mutation of map dimensions, grid origin, saved token coordinates or user permissions.
- **Isolation:** each inline board and staff editor owns independent viewport zoom/pan state. Multiple maps in one discussion must not affect one another.
- **Acceptance / regression:** check small/large and portrait/square/landscape images, desktop/mobile and light/dark Flarum themes. Map never exceeds its post's horizontal bounds or chosen window height; no Mithril keyed-vnode mixing, lost posts/composer/BBCode controls, accidental token moves, scrolling traps, coordinate drift or unexpected API writes. Verify editor drag and post-scoped authorization with two separate accounts.

## Branch and release discipline

1. Keep `main` for reviewed releases; do not merge the experimental `fix/floxum-audit-beta1` PR wholesale.
2. Branch from the last verified working commit for every focused fix; one concern per PR.
3. Run PHP syntax lint, JS build, and manual integration smoke tests. For cross-user features, use at least two Flarum accounts.
4. Before destructive operations or migrations: back up MariaDB, keep a Git commit/tag and independent repository backup.
5. Versioned releases are immutable tags. Store known issues and test results in the PR before merging.
6. **Never treat a successful JS build as proof that the extension works inside Flarum.**

## Historical beta baseline

- Recovery branch: `recovery/last-working-audit-build` (commit `821d761`).
- Current beta.2 branch: `fix/beta2-core-stability`, initially based on recovery.
- Earlier combined audit PR #1 is a **draft with confirmed regressions**; use it only for isolated reference changes.
- In beta.2, avoid edits to grid/movement and avoid destructive map deletion; both have dedicated subsequent releases.

### Owner-approved additions (2026-10-24)

Before further v0.3 work: add selection of a map in the new-discussion/reply composer, with atomic server publication and existing post-menu fallback; add staff-only token-owner autocomplete after three characters. Keep separate focused branches/PRs and real Flarum browser regression gates. These additions do not authorize active map BBCode, schema changes or a release.

### Requested presentation work (2026-10-25)

Focused follow-ups: circular token image fit; native user avatars in owner suggestions (confirmed meaning); per-map grid color/thickness. Preserve coordinates/permissions and verified composer/picker behavior. The style persistence migration must be reviewed and explicitly approved with a fresh DB backup before any existing forum upgrade. These requests do not authorize a release or automatic PR merges.


### v0.3 Alpha.1 in development — 2026-10-27

`feature/post-map-sync`: visible embedded boards share bounded token polling; actor-specific post privacy remains authoritative, local active writes and stale GETs are protected, network errors back off. No migrations/external realtime service. Final code `851f38b` passed 51 JS tests, 17 browser scenarios, PHP/Windows checks and both CI workflows; owner confirmed automatic cross-client movement and denial to the former owner after reassignment on 2026-10-27; background-tab manual checks remain separate. Exact runs and installation commands are tracked in PROJECT-CONTEXT and QA-v0.3-alpha1-post-sync. The next focused v0.3 work is competing-write conflict handling; presence remains provisional. Current last-committed-write semantics are not described as conflict protection.


### v0.3 Alpha.2 in development — 2026-10-27

`feature/token-move-conflicts`: current-state movement preconditions, transactional row locking and fresh ownership checks, stale-write rejection and explicit client recovery in post/editor. No schema migration. Old open tabs require refresh (428) before writes. Dedicated concurrency/ownership-race/active-drag tests supplement the Alpha.1 suite. Code `6499c8d`: 55 JS / 23 browser scenarios, PHP and Windows checks passed; runtime CI 40535360635 and Extension CI 40535360746 are successful. Owner acceptance is pending. See QA-v0.3-alpha2-move-conflicts. Presence and durable history remain future work.


### Proposed embed presentation follow-up — 2026-10-27

Owner requested above/below-text placement and spoiler-style collapse. [Design proposal](docs/EMBED-PRESENTATION-PLAN.md): per-attachment placement/default, viewer-local collapse and suspended polling while closed; existing defaults/rights preserved. Owner clarified that “map in a topic” means its first post, using the existing post association. This is not implemented and does not change the currently tested e917eaa build. Schema application remains subject to fresh backup and explicit approval.


### Owner-accepted baseline and approved follow-ups — 2026-10-27

e917eaa passed all four owner checks (ordinary forum/picker, conflict/retry, reassignment denial, background/network recovery). Release/merge is still a separate decision. Owner approved the presentation plan and requested generic creation placeholders plus local map background upload (pulled forward from v0.5). Implement these as focused branches; keep schema application subject to fresh backup/explicit approval. No other v0.5 layer/editor features are included.


### Local map backgrounds implementation — 2026-10-27

feature/local-map-backgrounds implements private PNG/JPEG upload/create/replace with existing URL fallback, server content/resource validation, scoped image reads and transactional compensation. Reuses Intervention Image with an explicit ^3.11 minimum for strip support; no new package/service. Includes the separately committed generic placeholders 7f3f0cb and presentation a4c3136. Auto tests and CI are recorded separately; owner acceptance of the new cumulative build remains pending. Existing-schema approval concerns only the two presentation columns. [QA](docs/QA-local-map-backgrounds.md).


### Token images and clipboard pulled forward — 2026-10-28

Owner explicitly added local character images and clipboard image paste to the background-upload task. `feature/local-token-images` implements create/replace, 512 px proportional token resize and explicit clipboard/file controls for both image types. Existing move/owner/privacy rules remain intact; no extra schema or dependency. Local 68 JS/build, PHP checks and full 34 browser cases passed, followed by 7 focused cases after the final picker refinement; remote CI and owner acceptance are separate gates. See [QA](docs/QA-token-images-clipboard.md). Presentation schema application still needs a fresh backup and explicit approval. Complete acceptance/release checklist before the next substantial v0.4 measurement/marker task; layers, fog and presence are not silently included.

Final source `494b41d`: runtime40604488627 (10m36s) and Extension40604488681 (29s) succeeded, including 34 browser cases, 68 JS/build, PHP/Windows and Composer/npm audits. Owner acceptance and presentation-schema application remain pending.

### Approved lab upgrade — 2026-11-07

Owner confirmed fresh backup and explicitly approved the two presentation columns. Checked installer3ec8a0a is ready; actual Windows deployment and functional acceptance are pending. No new feature/version or release permission is implied. Next gate remains owner QA/release checklist before measurement/markers.
