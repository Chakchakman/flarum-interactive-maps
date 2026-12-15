# Product vision: staff map library, maps in posts

Status: product requirements agreed 2026-10-20 and revised 2026-10-23. This is a design specification; individual milestones remain subject to local acceptance.

## User journeys

### Administrator / moderator / authorized game master
1. A user granted **Manage Maps** permission can see the "Карты" navigation and open the /maps control panel.
2. This panel lists, creates, edits and (after safe deletion ships) deletes maps. Ordinary members and guests do not see it and cannot access its APIs or the route.
3. **Preferred and approved UX (2026-10-23):** authorized staff attach a map **to an already saved editable discussion comment** using its three-dot menu (**«Прикрепить карту»**). They can copy `[interactive-map id=42]` from the staff map editor's **«Экспорт»** action and enter that reference in the attach dialog. The map appears under the comment without changing its authored text. The post menu provides a separate **«Открепить карту»** action; detach preserves map and tokens.
4. Staff can assign token ownership to a forum member in the map editor.
5. The chosen post renders an interactive map in the post body. The staff preview/editor can reuse the same reusable component as the player view.

### Player
1. Player opens a discussion they are permitted to view and sees the embedded map in the post, not a separate map index.
2. Player sees the grid and tokens for that embedded map, but cannot access the staff /maps catalog and cannot insert/edit/delete maps.
3. Player can move their own token directly inside that post. The change is optimistic and saved on the server, surviving page reload. Other players' tokens remain read-only.
4. The map must still work when the forum thread is scrolled, when multiple posts embed different maps, and after edit/reload.

## Rights model

A moderator group is *not* a privileged special group in Flarum 2. The administrator group automatically has full permissions, while a "moderator" group requires explicit configured permissions. Do not hardcode group ID 4 or grant all moderators blanket access by label.

Create named permissions via Flarum's admin permissions grid:
- `chakchakman-interactive-maps.map.manage`: staff catalog, create, edit, delete maps, assign token owners.
- `chakchakman-interactive-maps.map.embed`: attach existing maps to a post that the actor may edit.
- `chakchakman-interactive-maps.token.move-own`: logged-in player movement (subject to token ownership, map visibility and discussion/post scope). May be a built-in action rather than a broad group permission.

**Do not assume hiding a navigation link is authorization.** Apply server-side permission checks to the catalog, all admin API routes, map embeds and token moves.

For embedded maps, check:
- The requesting actor may view the **specific discussion/post** carrying the map.
- The map is actually associated with that post via a validated reference, not merely a guessed map ID.
- Admin/authorized map managers or the token's current assigned owner may move a token as appropriate; a regular player may move **only their assigned token** on an authorized, visible post embedding that map.
- The actor must be authenticated to mutate any token; sending an arbitrary `ownerUserId`, `mapId` or `postId` in a request must not bypass server authorization.
- Do not leak private maps/tokens through `GET /api/chak-maps/{id}`, the catalog endpoint, public forum bootstrap, or direct image-proxying routes.

## Technical architecture (proposed for v0.2.0)

1. **Separate data and UI:** independent reusable `MapBoard` component for grid, imagery, tokens, and pointer interactions. Staff editor and embedded post both reuse it; not a mounted copy of the entire `MapPage`.
2. **Preferred post-menu association, not formatter embedding:** store a staff-authorized map-to-post link in the existing association table and render a component below the saved comment, without inserting or parsing map markup in the authored post text. The exported `[interactive-map id=42]` is an inert **copyable reference used by the post-menu attach dialog**, not an iframe and not an active BBCode tag. Automatic marker parsing in post bodies is **not on the default implementation path**; consider only if a new explicit need emerges. Do not initialize a global single canvas.
3. **Authorization-bound embed:** use the existing `chak_map_embeds` association record with `map_id`, `post_id` and audit fields, created only through a permission-checked action. The API receives the post context and validates post existence, discussion visibility and association. A plain map ID must not bypass those checks.
4. **API split:** admin CRUD endpoints under `/api/chak-maps` protected with `map.manage`; player-specific GET and token-move endpoint scoped to `/api/chak-map-embeds/{postId}/...`, validating discussion visibility and the corresponding map/token.
5. **Performance:** load data only when an embedded map scrolls into view; suspend polling for off-screen posts; use differential token updates and avoid one separate full-map request per post every 5 seconds.
6. **Backward compatibility:** migrate existing map records without deleting them, do not break existing posts, and keep a temporary staff-only `/maps/{id}` editing view. Do not expose the old player detail route.
7. **Graceful fallback:** when a map is deleted or permissions are revoked, the post shows a safe human-readable placeholder (not broken DOM or a blank thread).

## Version boundaries and acceptance

- **beta.2 → stable v0.1:** remain focused on restore/create/open, movement, grid and API/performance regression fixes as scheduled. Do not import experimental PR #1 wholesale.
- **v0.2.0 alpha:** register permissions, hide and forbid staff catalog for members/guests (403 or 404), staff creation/management still functional.
- **v0.2.0 beta:** embed one map per post, with server-validated post visibility, assign token, owner movement from inline post. Test multiple embeds, post edit, and unauthenticated/private threads.
- **v0.2.0 final:** layout and performance checks, moderation group configured in admin UI, no data loss and no privilege escalation.

Cross-account test matrix:
| Actor | /maps catalog | Attach map to post | View map embedded in visible post | Move assigned own token | Move someone else's token |
| --- | --- | --- | --- | --- | --- |
| Guest | No | No | No for authenticated-only maps | No | No |
| Ordinary member | No | No | Yes when allowed to view discussion | Yes | No |
| Moderator granted manage/embed | Yes | Yes where post edit is permitted | Yes | As explicitly authorized | As explicitly authorized |
| Administrator | Yes | Yes | Yes | Yes | Yes |

If forum thread is private, ordinary members with no access to that discussion must see **no** map data even if they guess its ID.

## Composer attachment (owner-approved 2026-10-24)

Staff may also select a map while writing a new discussion or reply. Reuse the searchable picker; keep selection separate from content and allow changing/removing it before sending. Publishing must atomically create the post and its protected association after server-side manage/embed, map existence, post visibility and edit checks. A failed submission preserves text and selection, with no partial post to duplicate on retry. Discarded drafts create no association. The saved-post menu remains available, and markers in authored text stay inert. This explicitly extends the earlier saved-post-only UX.

## Token owner suggestions (owner-approved 2026-10-24)

While creating or reassigning a token, staff can search by the beginning of username after entering three characters, then choose a suggestion. Reassignment has explicit save/cancel. Empty selection removes only the owner, not the token. Server limits results and requires map management, does not return email/private profile fields, and independently validates assignment; ordinary players and guests cannot query this staff search. Native Flarum username rules remain unchanged.

## Token presentation (requested 2026-10-25)

Token images fill a centered circular viewport without stretching. Owned/unowned tokens and editor/sidebar/post views share the presentation; original images, board geometry, stored coordinates and movement permissions remain unchanged. User owner suggestions should show the user's native Flarum avatar, with its normal fallback when absent (explicitly confirmed by the owner).

## Per-map grid presentation (requested 2026-10-25)

Map managers can choose a #RRGGBB grid color and thickness from 0.5 to 5 px in half-pixel steps. The same style appears in the editor and every authorized post embedding that map. Preserve white/48%-opacity/1px legacy defaults and all geometry/ownership rules. Persisting these settings requires the additive schema change documented in QA-grid-style.md; applying it to an existing forum remains subject to backup and explicit owner approval.


## v0.3 first step — visible token snapshots (owner-authorized 2026-10-27)

Embedded boards share an authenticated read-only batch endpoint scoped by post visibility, with at most 20 post IDs per request. Poll only visible/near-visible boards in visible tabs, about every five seconds, with bounded error backoff and no overlapping cycles. Update token positions/ownership without resetting viewport state or replacing active local moves; reject a read whose local activity epoch changed while it was in flight. Unavailable posts reveal no map/token data. The first step retains existing write semantics; distributed conflict rejection and presence are subsequent work, not a guarantee already provided. No schema change or paid realtime service is introduced. Background/grid/title changes retain the explicit refresh action in this step.


## v0.3 next step — conditional movement (2026-10-27)

Both movement routes require a current-state validator carried by token reads. Under a short DB row lock, recheck access/owner, compare state and save; reject stale writes with 409 and authorized current state. Reject missing preconditions with 428 so old clients cannot silently overwrite a protected write. A client conflict cancels stale pending/active intent, shows local feedback and requires a new deliberate gesture; it never automatically replays over another client. This step uses no schema change and does not claim monotonic gesture history (an identical restored state can reuse its validator). Permissions remain independent of the validator.


## Per-attachment presentation (owner-approved 2026-10-27)

The attachment picker/composer offers above/below-text placement and initially expanded/collapsed state. A topic map is the first post's ordinary attachment, as explicitly confirmed. Persist these defaults per map/post association; existing attachments remain below/expanded. Only existing manage+embed+editable-post staff may change shared settings. Each authorized reader independently toggles their local view without changing the persisted default. Collapsed boards do not poll or initially fetch images/tokens; reopening proves current visibility and refreshes positions before allowing movement. Preserve in-flight write semantics, privacy and ordinary Flarum header/body/controls. Schema application to an existing forum requires a fresh backup and separate owner approval.

## Local map background upload (owner-requested 2026-10-27)

Map managers may select a background image from their device as an alternative to a URL. File bytes and dimensions must be bounded and validated server-side; filenames/MIME supplied by a browser do not authorize content. Store uploaded map images outside the public assets directory and serve only to map managers or authenticated viewers of an authorized visible post carrying that map. Avoid new paid services/dependencies, keep existing URL backgrounds and token images working. Exact supported raster formats/limits and backup requirements are documented with the implementation. The original background request did not include token-image uploads; the subsequent owner request below explicitly adds them. Layers and an image editor remain outside this scope.


## Token image uploads and clipboard (owner-requested 2026-10-28)

Map managers may upload a PNG/JPEG while creating a token or explicitly replace an existing token image with save/cancel. Preserve token ownership, coordinates and movement precondition; ordinary players do not gain image-edit rights. Reduce token uploads to at most 512 px per side without stretching or upscaling. Keep existing URL images working. Uploaded token images use the same private storage/content/resource checks as backgrounds; image reads require management permission or an authenticated viewer of a visible post carrying the token's map.

Both maps and tokens support device selection, one explicit clipboard button with a Ctrl+V hint and direct image paste while the upload dialog has focus. Let link and name fields handle pasted text. Never read the clipboard on load or intercept ordinary composer text paste. Clipboard permission/security-context failures must offer Ctrl+V or file selection without losing a selected file. No new schema or dependency is needed for token images/clipboard; the separate presentation migration still requires approval.

## v0.4 — spell-area preview

On any loaded, gridded post map an authorized reader can privately place, drag, recolor, resize and rotate up to 16 figures. Circles use radius, squares use side length, lines and rectangles have independent length and width, and cones support length, direction and aperture. Lengths are in half-cell steps. The focused board supports arrow keys. Closing the tool discards personal state. A global map editor may explicitly publish the group from the post after naming and confirming it.

### Saved spell and pencil layers · 2026-12-15

Map editors use the layer list to create, edit, hide, reorder or remove groups of spell figures and freehand drawings. Pencil drafts support mouse, touch and stylus, selectable stroke color and width, whole-stroke erasing, undo, redo and clearing. Published art uses the unrotated image coordinates and follows zoom and rotation. Readers see saved, visible layers wherever that map is attached. The server filters fog-covered strokes and figures from both post reads and synchronization. The pencil is only in the map editor. Assigning a session GM or a move reviewer does not grant map editing permission.

## v0.4 — distance ruler

Readers of an attached map with a visible grid can place two points with a click, a tap or the keyboard. The ruler displays straight-line distance in grid cells, with up to two decimals. It measures geometric distance and applies the same scale horizontally, vertically and on a diagonal. A third point starts a fresh measurement. The line stays aligned with the map when the reader zooms. Ruler and spell preview share the board and only one is active at a time. The ruler belongs to the reader's current view.

### Scene editing and orientation · 2026-12-15

In the staff editor, directly draw rectangles for layers and fog. Keep two-corner and percentage entry, and allow renaming from the canvas and item list. Only saving publishes the draft. A 90° turn fits the board and changes the shared map orientation. Image-space coordinates remain authoritative for tokens, fog masks, labels, grid alignment and movement requests. Post labels remain upright. Full layer editing stays on the staff page. Editors can publish spell previews from a post.

Keep the sidebar compact. Open background sources from one button and the creation form from the token list. Use the same name, image and action layout for both creation dialogs, with an optional owner field before the token actions. The uploaded map itself supplies the fog mask. Show the upload guidance only when the server lacks the private background. Staff can drag a label to move its marker, click to edit its name and change its size in the layer editor. Players see the published label at its saved size.

### Map catalog · 2026-12-15

Staff can open a blank creation dialog from the catalog header or the single plus centered below the newest card. The catalog displays the supplied cards in creation order, oldest first. The picker retains its own ordering. Both actions create an independent map. The card opens the editor. A separate trash button inside the card asks for confirmation with the map name and ID and keeps the user in the catalog.
