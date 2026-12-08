# Changelog

## 3.2.1 — Glass appearance and preview reliability

- Consolidate Library, Photos, Videos, and Favorites in a single toolbar. Keep compact dock button targets stationary while revealing labels and opening menus.
- Customize light or dark glass with adjustable transparency, glare, frost, refraction, menu motion, and logo effects. Save appearance per browser and import or export a JSON profile.
- Expand portrait media with floating controls and show a loading gradient during carousel navigation. Show live resource gauges and library breakdowns in Operations.
- Version browser assets by content so new frontend files load after an update.
- Schedule preview preparation fairly across mounted libraries, stitch highlights in bounded batches, and recover missing or interrupted previews.

- Autoplay up to eight visible previews on computers and four on phones and tablets. Each browser can adjust the limit up to 64.
- Play clips up to 30 seconds in full and the first 30 seconds of clips up to one minute. Longer videos use stitched five-second samples, targeting one per 30 seconds of source time, with a default cap of 36 samples.
- Prepare optimized video previews from the saved catalog in a separate, resumable queue. Give visible videos priority and keep ready previews playing while others encode.
- Default optimized previews to a 640-pixel width cap. Show source-time markers and release idle gallery decoders while retaining a bounded gallery DOM.
- Add a customizable compact glass dock, focused Node and folder menus, and optional hover enlargement.
- Add a 1-, 3-, or 5-item viewer carousel with a synchronized filmstrip.
- Confirm permanent deletion directly in the viewer. Recoverable Trash from older versions remains in Dashboard.

## 3.2.0 — Catalog reuse and playback controls

- Reopen the saved SQLite catalog on restart and automatically index only newly configured libraries by default.
- Keep recent media reads in a bounded host RAM cache with persistent disk backing. Recommend a Docker memory limit based on available RAM during guided setup.
- Add player shortcuts, single-video looping, remembered volume and mute, and one Favorites control. Remove the ordinary player download action.
- Add opt-in media Trash with restore and individually confirmed permanent deletion.

- Restored separate Options and Settings menus. Gallery and player preferences live in Options. Settings groups library work, backups, host folders, nodes, updates, and the owner account.
- Added a directory inventory in Dashboard. It counts files without decoding them, compares saved paths with the media catalog, and exports differences and unreadable directories as CSV.
- Added folder-list import and export, with review before saving. Saved folder order sets the initial library for new viewers.
- Added independent, persistent manual repair requests and browser controls to start or pause indexing and pause or resume repairs.
- Added a host power page for guided Docker installations so the owner can start a stopped gallery and follow a migration after the gallery goes offline.

## 3.1.1 — Scan recovery

- Skip a stalled file from Dashboard, let unresponsive file workers time out, and retry individual failures in Media repairs. Healthy files and queued folders can continue.
- Check source metadata close to the actual read and verify source stability before publishing results. Report which file attributes changed and flag mount changes during a scan.
- Report scan totals every five minutes and keep the underlying FFprobe error available when a video cannot be read.

## 3.1.0 — Launch Edition

The first public launch brings the local gallery, multi-machine library
switcher, and large-library tools together. This release keeps the existing
3.x version sequence, so previous installations can upgrade in place.

- Offer browser preview memory budgets up to 2 GiB and keep more timeline clips on the server, with scan worker sizing that accounts for RAM cache space.
- Move failed imports and playback jobs to Dashboard → Media repairs with a separate asset detail page.
- Control startup scanning, file watching and scheduled rescans from Settings.
- Check and install updates from Settings or Start-Here in a guided Git checkout. Both use the official GitHub `main` revision and skip a current running build. A private host helper applies browser-requested updates with the installation's saved mounts and storage.
- Open a completed catalog by default on startup. Check the media roots independently of preview settings and allow an active scan to pause and resume from Dashboard.
- Preview long videos with five-second samples from successive minute marks, fetched and cached on demand.
- Show nested folder storage in a Dashboard treemap using the existing catalog. Keep creator grouping in Artist map.
- List unresolved media errors and export their original files through the owner-authenticated Wget helper.
- Configure RAM, swap and local or LAN access from Start-Here, including for an existing guided installation.
- Choose a Server or Node role during setup or in Settings. Servers can add nodes to their switcher.
- Show the active folder in the gallery header and restore the folder and browsing position after a reload.
- Retry a single failed import from its Dashboard notification or log entry and rebuild its cached derivatives.
- Add an opt-in double scan-worker budget for hosts with spare CPU and RAM. Keep source read concurrency independently configurable.
- Show active scan operations, recent outcomes, source hashing progress and storage waits in Dashboard. Keep recent operations with completed scan reports.

## 3.0.0 — Portable libraries and deployment benchmark

- Measure real filesystem block size for cache limits, snapshots and disk alerts, including Docker Desktop host-backed mounts.
- Add an owner-only Dashboard benchmark for available processor and memory resources, host cache capacity and I/O, and the current browser connection. Show preview and storage suggestions alongside an exportable JSON report.
- Release portable Start-Here storage and migration, durable preview and playback caches, and independent library nodes with verified identities.
- Release parallel scan improvements, the consolidated Dashboard with notifications, anchored View and Settings controls, HTTP on port 80 for new installs, and optional certificate-backed HTTPS on port 443.

## 2.3.0-dev.2 — Large-library performance and operations

- Keep scan workers busy through a continuous bounded pipeline, reuse SQLite statements and load per-item history on demand. Show allocated disk use for cache sizing.
- Add an empty-gallery scan action, persistent Dashboard notifications with media paths and issue IDs, and a log at the bottom of Dashboard.
- Anchor View and Settings below their menu controls. Improve peer reconnection and address verification, use HTTP port 80 on fresh installs, and add optional certificate-based HTTPS on port 443.

## 2.3.0-dev.1 — Portable host cache

- New Start-Here installations keep persistent state and generated previews in private host directories. The launcher can stop, reopen or prepare a standard guided installation for a move.
- Cache viewed original-file ranges on the host for repeat playback. Keep an optional bounded set of optimized previews in browser tab memory.
- Add Compose overlays for portable disk storage and optional RAM snapshots.

## 2.2.0 — Owner access, archived originals and Intel Quick Sync

- Require owner sign-in for library pages, media, feeds, and downloads. Remove the guest sharing controls and ignore old guest settings during upgrades.
- Add optional conversion to the standalone media audit. Validate each replacement before archiving its original in a sibling `.vidstream-source-originals` directory. VidStream excludes that directory from the library.
- Support opt-in Intel Quick Sync H.264 encoding for newly generated previews and compatible playback copies, with software fallback.

## 2.1.0 — Large-library browsing and import

- Reuse a bounded set of recent posters and optimized video previews while browsing. Resume visible previews when the tab returns. Pending optimized previews show a poster until their generated clip is available.
- Schedule derivative work in small batches across selected media mounts, show scan progress, and optionally serve a fully reconciled catalog on restart without an immediate scan.
- Reduce repeated SQLite sorting for gallery pages and avoid hashing an unchanged compatible copy repeatedly after verification.
- Add a standalone, resumable media audit that checks sources without modifying them.

## 2.0.0 — Headless setup and safer defaults

- Start-Here detects desktop pickers, falls back to the terminal when one cannot open, and offers Tab completion during first-time setup and when adding a folder. It prints access instructions for SSH sessions.
- Plain Compose on an unconfigured checkout prints setup instructions. Manual deployments require an explicit `URL` and publish to localhost by default. Existing LAN deployments can set `STREAM_HTTP_BIND` to their intended interface. New guided and manual services use `no-new-privileges`.
- Hardened original and ZIP downloads, private media caching, file-stream cleanup, malformed request paths, and forwarded scheme handling. HTTPS reverse proxies must explicitly enable `TRUST_PROXY=1`.
- Reduced library scan work by reusing the photo and video processing recipes and indexing absent media by content hash for relocation checks.
- Removed standalone test files and their browser tooling from the checkout. GitHub validation checks source syntax, Docker configuration, and container startup.

## Unreleased

- Added an end-user guide, command reference, and Docker Hub publishing setup guide. The README now leads with features and guided setup.
- Moved Docker to the Node.js 24.22.3 security release on Debian Bookworm and moved GitHub Actions to supported Node.js 24 actions and Ubuntu 24.04 runners. Updated Playwright and its bundled test browser.
- Removed unused Node package managers from the server image and limited pip installation to builds that enable optional object recognition.
- Corrected the manual multi-platform build helper to refresh the base image and use the current Dockerfile's default recognition settings.

## 1.11.0 — One-server folder collections and optional RAM cache

- Added an owner-configured top-left folder menu with named shortcuts to any nested relative media path. Selection includes descendants, persists per browser and scopes gallery search, pagination and player neighbors without rescanning or extra sign-ins. Configuration stays in the durable database; removing a shortcut leaves media and history intact.
- Hide the automatically enumerated album/artist selectors once manual shortcuts are configured. Indexed literal path ranges avoid sibling and SQL-wildcard matches; scoped metadata is cached and legacy lists can be skipped. Guest menus omit paths and collections containing no guest-visible media. Folder shortcuts remain navigation rather than new access rules.
- Hydrate media and controls near the viewport and release distant contents while retaining lightweight masonry shells. Artist highlights track mounted tiles instead of rescanning the loaded catalog. Keyboard focus, dense layout, scroll geometry and manual video sizing remain intact.
- Added opt-in bounded Docker tmpfs cache with verified startup restore, graceful-shutdown snapshots and cache-only cold starts. Atomic publication preserves the previous committed snapshot after interrupted writes; stale incomplete generations are cleaned conservatively. Data, accounts and history remain persistent. Existing disk cache imports without deletion and disk mode remains the default.
- Moved generated session keys into persistent data with migration from legacy cache storage. Shutdown stops new requests, pending work, scanning and recognition downloads before snapshotting. Documented memory limits, forced-stop limits and the broader data loss caused by deleting all Docker volumes.
- Validation: syntax checks, 120 unit/integration tests, 45 common browser checks, 21 independent-library browser checks and 17 Compose configuration checks passed with zero browser page errors. At 960 loaded test items, peak mounted contents were 80 tiles, 65 image sources and 8 video sources; lightweight shells still accumulate. Five isolated real Docker checks verified tmpfs, clean stop, byte-identical restore, cold start and test-volume reset. Docker cache checks used a minimal Node image rather than rebuilding the production codec image. Generated fixtures only; no personal deployment or media changed.

## 1.10.0 — Direct controls and focused media hosting

- Consolidated all reviewed work on main and retired the final separate node branch after ancestry verification. Main is the only branch; merged history remains intact.

- Replaced the Settings category launcher with immediately visible appearance, player, library and account controls. Nodes, maintenance and history use direct disclosures and load only when requested.
- Simplified View options into a single panel with one media-size slider. Removed overlapping global size/density controls; individual and randomized video enlargement remain available.
- Removed video upscaling, smoothing/interpolation, enhancement runtimes/model downloads, job execution/control, sample comparison and clean-library exports from the product. Prepare media externally and mount the finished folder instead.
- Preserved source files, existing outputs, archives and historical database records. Retired jobs do not resume; normal preview generation, native playback, compatible playback copies and optional search recognition remain.
- Kept the 90% viewer, first-visit lifecycle, browser-local effects, zero-gutter gallery, persistent preferences and independent library switching.
- Ignored delayed native close events after Settings is reopened through browser history, keeping restored controls, requests and advanced panels intact.
- Validation: 99 unit/integration tests, 35 common browser checks, 21 node browser checks and 14 Compose configuration checks passed. Browser suites reported zero page errors. An isolated Docker build/import/range-playback check passed using generated media; no live deployment or personal media was changed.

## 1.9.0 — Integrated main and explicit Docker storage

- Merged the reviewed node branch into main, preserving both histories. Main is the official release with independent library switching.
- Removed the repository media-folder skeleton and automatic host media bind. Operators explicitly enable an existing folder at the stable container path `/media/original`; the commented example is read-only and rejects missing host paths.
- Published standard HTTP port 80 by default, configurable with `STREAM_HTTP_PORT`, while keeping the container's HTTP port at 4000. HTTPS/443 still requires proper TLS termination; hostname resolution remains a LAN responsibility.
- Kept catalog/cache volumes and moved new installations' default archive storage to the persistent `stream-originals` volume. Existing archive binds must be retained when upgrading until deliberately migrated.
- Updated installation, upgrade and node-address guidance. Existing private deployment overrides continue to supply external media and archives. No new animation or gallery behavior is introduced here.
- Validation: 132 unit/integration tests, 28 common generated-media browser checks, 21 independent-library browser checks and 14 Docker configuration checks passed. Both browser suites reported zero page errors. This release was not deployed automatically; the user will pull and rebuild it.

## 1.9.0-node.2 — node build visibility and common fixes

- Brought the consolidated main fixes into the separate node branch without merging node features into main.
- Added visible running-version/server/owner information and versioned assets; an existing tab must be reloaded after updates.
- Preserved owner controls on obsolete media URLs and show Nodes with a sign-in explanation for guest views while retaining private API checks.
- Updated guidance for the two remaining branches.

## 1.9.0-node.1 — VidStream-node

- Added independent library nodes with persistent identities, saved connection directories and a top-center library switcher. Browsers stream directly from the selected server, without a central media proxy or shared catalog.
- Added owner-only Nodes settings for names/reachable addresses, bounded identity checks, saved connection removal, availability and optional IPv4 LAN discovery. Discovery is an untrusted hint and never exchanges credentials/configuration or copies media.
- Retained offline connections, pinned checked identities, blocked known identity replacements and added a browser-only return link across origins, including locked sign-in screens.
- Scoped new session cookies/tokens to each instance so independent logins on the same hostname at different ports coexist. Existing sessions can migrate; malformed unrelated cookies no longer break authentication.
- Kept the native launcher stopped when a late child readiness message arrives during/after shutdown.
- Added portable manual-connection guidance, an optional Linux host-network Compose overlay, isolated multi-server browser tests and an optional actual-LAN smoke check. Automatic discovery remains dependent on OS/network/Docker multicast support.

## 1.8.0 — consolidated main

- Consolidated the already-merged development work and tested design checkpoint into main; node development stays separate.
- Added a visible Settings build/version, server address and owner/guest indicator, plus versioned stylesheet/script URLs. Existing browser tabs still need a reload after server updates.
- Fixed obsolete media links rendering authenticated owners as guests and hiding owner Settings categories. Guest private/missing links remain indistinguishable.
- Shared the non-node malformed-cookie and late-launcher-readiness fixes with main; node discovery, connections and scoped node sessions remain separate.
- Compared main, Dev and Design using the same generated-media browser checks; gallery/player geometry remains unchanged.

## 1.8.0-design.1 — VidStream-Design-Test-1

- Recorded the permanent self-hosted product direction: downloadable software serving the user's own locally available media.
- Added theme-aware sign-in polish, keyboard focus handling, real loading/error/retry feedback and a compact dismissible welcome notice without a blocking splash screen.
- Added browser-local first-visit/fresh-login state. Successful sign-in or owner setup rearms the experience; an authenticated reload/browser reopening does not. Empty/error responses retain the first media entrance for a later usable batch.
- Replaced repeated tile insertion animations with a bounded first-visible-batch entrance (up to 18 tiles, at most 600 ms total). Reduced motion, Data saver and Subtle/Off effects skip decoration. No new dependencies, grid spacing changes, or player size changes.
- Added isolated lifecycle and Chromium checks. Multi-node library switching remains deferred.

## 1.8.0-dev.1 — VidStream-Dev-Test-1

- Restored the larger 90% viewport player while retaining blur, native controls, background scrolling and layered navigation.
- Added permanent media IDs, SQLite catalog paging, content/recipe separation, conservative move matching and verified manual relinking. Migration creates pre-schema-3 backups; older code needs a restored pre-migration database.
- Staged imports show basic records/posters first; preview/analysis failures retain working media. Offline/missing sources retain their identities and history.
- Added durable work status and Browse/Balanced/Process presets, a bounded foreground identity/poster lane, and one heavy operation at a time.
- Added compatibility playback copies, five-second enhancement samples, synchronized comparison, recipes, output verification/provenance, active-version approval, confirmed publication to the source library, external original archives, restore and interrupted-publication recovery.
- Made SDR/8-bit/CFR/AAC output policy explicit; unsupported HDR/high-depth/anamorphic enhancement is refused. Space admission uses a conservative working estimate.
- Replaced gallery-sized SVG outlines with tile-local borders, released offscreen media sources/observers, batched tile insertion and added per-device effects and diagnostics. Active-preview settings remain user-controlled.
- Added recent/unfinished/less-seen sorting, saved filters, pinned actions, per-item artist labels, storage accounting, consistent catalog snapshots and explicit raw-event retention.
- Added a lightweight experimental native launcher and committed isolated Chromium regression checks to CI. Physical-device performance and cross-platform packaging remain separate validation work.

## 1.7.0

- Media-shaped viewer cards fit the source resolution and aspect ratio, reserve toolbar/stats space, and resize when enhanced media or viewport dimensions change.
- Settings and View options use category screens with Back, Escape, outside-click and browser Back/Forward navigation through individual levels. Choosing a setting keeps its section open.
- Zero gallery gap, outer padding and tile corner radius with artist outlines off; optional outlines retain only a 1 px seam. Fixed zero-gap masonry measurements.
- Hardware settings distinguish OS/VM RAM, container ceiling and quota/affinity-constrained CPU capacity, with allocation and GPU guidance. Resource defaults are unchanged.
- Recorded the user's requirement to explain every user-facing terminal command in AGENTS.md.

## 1.6.0

- Reworked the media viewer into a centered 90% browser-sized player so the blurred, scrollable gallery remains visible around it.
- Added a device-local 0–30 px viewer blur control under Settings → View.
- Added optional live “Stats for nerds” playback telemetry in the existing bottom dashboard dock, including source and viewport resolution, measured presented FPS, dropped frames, buffer, playback state, codecs, and original/enhanced source.
- Added a playback-speed selector, viewer settings shortcut, contained info/edit panels, keyboard focus handling, and prompt release of closed media.
- Backdrop clicks still close the viewer, while scrolling over the backdrop moves the gallery without interrupting playback.

## 1.5.0

- Dashboard library treemap, sized by storage or file count, with artist drilldown and an all-files nested view.
- Optional fine per-tile artist borders, hover/focus highlighting, and reusable shuffled colors without adding gallery gaps.
- All-media artist sorting clears gallery filters and keeps artists together regardless of favorites or creation dates.
- Authenticated, paginated map catalog with refresh detection when the index changes.

## 1.4.0

- Web-managed enhancement runtime/model installation, server enable/suspend switch and confirmed library batches; verified native Apple GPU support.
- Resumable clean-library exports, checked manifests, untouched originals and archived superseded exports.
- Locked first-time owner setup with salted passphrase hashing; functional logout, persistent whole-library access control and retained LDAP support.
- Live scoped CPU/RAM/GPU/VRAM/storage/network dashboard with persistent observed byte totals and native macOS telemetry.
- Compact translucent selected controls, grouped View options, tabbed Settings and device-local playback preferences.


## 1.2.0

- Durable SQLite favorites, pins, bookmarks, visibility, import dates, and revision history, separated from rebuildable previews.
- Full-frame responsive media, touch zoom/pan, stable toolbar and sliding information/edit panels.
- Fixed Debian/ImageMagick 6 photo metadata scanning (`identify` did not support `-auto-orient`).
- Extended ExifTool metadata, protected admin-only paths/GPS/history, compact glass footer, and reduced background flicker/load.
- Native-FPS preview rebuild and browser cache invalidation; original preview source and pause/resume controls.
- Ten YOLOv8/YOLO11 detection presets with pinned Hugging Face downloads and offline placement help.
- Beta photo crop/resize and video crop/trim with archived originals and revision manifests.
- Node 22.13+ required. Docker adds a persistent stream-data volume; retain it across updates.


## 1.1.1

- Fixed the startup restart loop by making `main()` asynchronous so its caller can handle rejected startup errors with `.catch()`.
- Added a regression test that launches the real server, checks `/health`, and verifies clean shutdown.

## 1.1.0 (GitHub-ready iteration)

- Preserved the lightweight, dependency-free Node.js gallery instead of replacing it with a heavyweight library manager.
- Video preview encoding can reach 60 FPS when the original has at least 60 FPS (`VIDEO_PREVIEW_FPS`, default 60). A 24 FPS source remains 24 FPS instead of duplicating frames.
- Configurable simultaneous gallery preview decoder limit (4–64, default 8), with hovered videos prioritized, and playback paused when the page is hidden or a lightbox is open.
- Per-video expand button, global normal/2× video sizing option, and continuous tile-width slider. Preferences live in browser local storage.
- Creator origin labels, colored tile outline, creator filter and grouped display by top-level folder; nested folders remain available as albums.
- Created/imported date filters and minimum short-edge resolution filtering (720p+, 1080p+, 4K+).
- Fixed on-screen photo/video/unsupported/unreadable counts with last-scan duration. The HTTP server starts immediately and scans in the background, so a slow NAS does not block cached-media browsing.
- Admin-only library audit dashboard: charts, per-creator and format breakdowns, recent scan history, unsupported/error list, and paged inventory.
- Safety: unreadable NAS mounts do not purge existing indexed files; admin restriction for manual rescan; guest-safe album/object metadata; health endpoint avoids disclosing private counts.
- Optional local AI model download/selection on the audit dashboard; CPU/RAM/GPU detection inside container; optional NVIDIA passthrough Compose overlay. Defaults to a lean non-AI image.
- Added automated tests, CI workflow, safer Git ignore patterns, and deployment/security documentation.

**Verification:** Node test suite and source syntax checks run locally, and a real 60 FPS source was transcoded to a 60 FPS preview. HTML interaction was tested in Chromium with API responses sourced from a running sample server. A complete Docker build, real GPU inference, live Synology LDAP, and real NAS deployment still need validation on the target machine.
