# VidStream technical handoff for performance review

Source snapshot for the local VidStream checkout, December 11, 2026. The package reports version **3.2.1**. This handoff includes local changes beyond that version label. Review the checked-out code together with this document.

Audit catalog and scanning latency, concurrent gallery playback, client rendering, cache efficiency, and container or proxy overhead. Preserve the product's deployment model. VidStream serves media already present on each user's machine, attached storage, or mounted share. All included configurations are repository defaults or examples.

## 1. Tech stack and folder structure

VidStream is downloadable, single-owner software for self-hosted browsing and sharing of existing media. Every server or node owns its configured local source folders, database, credentials and background jobs. Hold that architecture constant when evaluating changes. The Node server can run natively when the host supplies the required media tools. Docker is the packaged setup, and the consuming browser can run on the same machine or the LAN.

| Area | Source and implementation |
| --- | --- |
| Runtime | <code>package.json</code> declares Node ≥22.13 and zero runtime npm dependencies. The <code>Dockerfile</code> uses <code>node:24.22.3-bookworm-slim</code>. CommonJS on Node's HTTP server with a custom router, embedded <code>node:sqlite</code> and browser-native HTML, CSS and JavaScript. |
| HTTP | <code>server.js</code>, <code>lib/router.js</code>, <code>lib/handlers/</code>, <code>lib/serialize.js</code>, <code>lib/serve-file.js</code> and <code>lib/template.js</code>. |
| Catalog and mounts | <code>lib/db.js</code>, <code>lib/library-store.js</code>, <code>lib/catalog.js</code>, <code>lib/folder-collections.js</code> and <code>lib/config.js</code> scope the catalog to configured mounts, store metadata, preserve item identities, filter and paginate. |
| Processing | <code>lib/scanner.js</code>, <code>lib/media-photo.js</code>, <code>lib/media-video.js</code>, <code>lib/video-encoder.js</code> and <code>lib/vision-*.js</code> use FFmpeg/ffprobe, ImageMagick, ExifTool, OpenCV, NumPy and Tesseract. Optional Torch/Ultralytics serves recognition tags. |
| Scheduling and cache | <code>lib/scan-schedule.js</code>, <code>lib/queue.js</code>, <code>lib/work-coordinator.js</code>, <code>lib/preview-backfill.js</code>, <code>lib/derivative-cache.js</code>, <code>lib/source-read-cache.js</code>, <code>lib/media-memory-cache.js</code>, <code>lib/cache-runtime.js</code>. |
| Operations | <code>lib/quick-inventory.js</code> and its worker, <code>lib/media-repair-queue.js</code>, <code>lib/media-trash.js</code>, <code>lib/maintenance.js</code>, <code>lib/diagnostics.js</code>, <code>lib/benchmark.js</code>, <code>lib/resource-monitor.js</code>, <code>lib/node-manager.js</code> and <code>lib/node-discovery.js</code>. |
| Setup | <code>Start-Here.sh</code>, <code>Start-Here.ps1</code>, <code>Start-Here.bat</code> and <code>scripts/setup-compose.js</code>; <code>lib/host-management.js</code>, <code>lib/app-update.js</code> and host-side Python helpers for optional host operations. |

The standard toolchain also includes shell and PowerShell setup entry points, a Windows batch launcher, Python host tools and stand-alone audit scripts, and YAML Compose and CI definitions. The browser uses IntersectionObserver, ResizeObserver, CSS Grid, native media elements and Web Audio for the optional ambient effect. SQLite is accessed through Node's built-in binding. Node and the browser execute the source JavaScript directly.

## 2. Docker and web server

- **Manual Compose.** <code>docker-compose.yml</code> builds and runs the app. By default it publishes host loopback port 80 to port 4000 and requires an operator-supplied <code>URL</code>. LAN access requires a suitable interface binding and browser hostname or IP. The base service uses named volumes for data, cache and saved originals. Media mounts are supplied separately. RAM defaults to <code>2g</code> and the combined memory-plus-swap limit defaults to the same value. Cloudflare tunnel and rclone are optional profiles.
- **Guided setup.** <code>scripts/setup-compose.js</code> generates a separate <code>compose.yaml</code> with the chosen image, RAM and swap, network bind and port, server/node role, initial theme, and ordered mounts under <code>/media/collections</code>. The first mount is primary. It defaults to writable media mounts and enables media trash on them. The manual mount example uses read-only binds. Guided installs ordinarily bind <code>vidstream-local/data</code>, <code>vidstream-local/cache</code> and <code>vidstream-local/originals</code>. For migration, preserve the generated Compose and stopped installation state, then remap source mounts. Verify which Compose document and project created each running installation before updating it.
- **Proxy.** This checkout supplies Caddy through <code>docker-compose.https.yml</code> and <code>deploy/Caddyfile</code>. It resets direct app port publishing, publishes 80/443 on Caddy, redirects HTTP to HTTPS and proxies to <code>stream:4000</code>. The operator supplies hostname and certificates, and the default bind remains loopback. Caddy is the only reverse proxy configuration supplied in this checkout.
- **Overlays.** <code>docker-compose.media.example.yml</code> shows folder binds; <code>docker-compose.portable.yml</code> replaces named volumes with host binds; the two RAM overlays pair tmpfs with persistent snapshots; the SMB overlay uses a read-only CIFS mount; the host-network overlay replaces the normal port mapping; the GPU overlay requests NVIDIA devices. The NVIDIA overlay and optional CUDA recognition are distinct from video preview encoding. Encoding selects software H.264 by default or explicitly configured Quick Sync, which needs a usable render device and drivers and falls back to software. Cgroup, VM and device visibility should be measured for each deployed machine.

| Location inside container | Persistence |
| --- | --- |
| <code>/app/data/library.sqlite</code> | Catalog and IDs, settings, favorites, resume positions, activity and scan/task state. SQLite uses WAL and <code>synchronous=FULL</code>. This directory also contains owner/session material and migration backups. The shallow inventory maintains <code>quick-inventory.sqlite</code> separately. |
| <code>/app/.cache</code> | Thumbnails, larger photo sizes, posters, pre-encoded preview MP4s and full-length compatible playback files. They persist on the configured disk volume or bind as they are generated. <code>index.json</code> is the legacy migration source, and the editor still invokes a legacy full-catalog save. Normal boot hydrates from SQLite. |
| <code>/app/originals/original</code> | Configured archival location. Scanner traversal excludes local state, archival and trash directories so they do not become duplicate gallery items. Source media stay on their separate mounts. |
| <code>/app/cache-snapshot/.ram-cache</code> | When the RAM overlay is selected, snapshots derivative files from tmpfs to disk on graceful shutdown using a verified manifest, staged generation and atomic pointer. The app restores the previous complete generation before serving requests. A forced kill or power loss can cost work since that generation. A cold start skips restoration until the next successful save. |
| <code>viewed-source/</code> | Persistent blocks cached when serving original media, normally under the disk cache or next to the snapshot directory in tmpfs mode. This directory is excluded from RAM snapshots. |
| Browser and OS memory | The browser preview cache, Node RAM blocks, tmpfs and the OS page cache are different layers. Restart discards process RAM, while persistent derivatives and original blocks can still serve later requests. Private media response headers use <code>private, no-store</code>. |

Removing Compose named volumes can delete SQLite state, preview media and archives stored in those volumes. The same operation leaves host directories used as bind mounts on disk. Keep real mounts, generated local Compose documents, owner state, logs, database contents and TLS keys out of the peer-review packet.

For ordinary HTTP the browser connects to the Node service. In the HTTPS overlay Caddy forwards the same application routes to Node. Caddy has no file-serving, transcoding, range-slicing, or cache rule in the supplied configuration. Node checks a static asset allowlist before its owner-session gate, serves those assets from `public/` with `Cache-Control: no-cache` and `Last-Modified`, and sends `private, no-store` on media and API responses. Static asset URLs have a content-derived version in the query string. Thumbnail lookup, original authorization and stream selection all happen in Node. The base Compose port mapping exposes the Node HTTP service directly. See the complete repository configs in the appendix. [HTTP dispatch](../server.js) · [File response](../lib/serve-file.js)

## 3. Backend, indexing and API

### Scan lifecycle

1. Startup loads configuration and restores optional cache snapshots, opens SQLite, initializes auth and scheduling, then listens on HTTP and wakes preview backfill. Startup rescanning defaults off. Previously indexed roots normally serve their saved catalog; unknown roots can scan automatically. Explicit startup scan, timers and watchers can initiate other work. Interrupted scans record that condition and preserve item changes committed before interruption.
2. The scanner validates root identity, enumerates directories with bounded workers, classifies media, checks filesystem identity and cached derivatives, and reconciles the catalog. It can reuse hashes and derivatives for matching sources and settings. A new, changed or forced source can be fully read for its digest. An all-library import admits work across mounted roots in round-robin order. Unreadable mount paths are tracked separately from entries that genuinely disappeared.
3. Processing has basic metadata/poster, preview and recognition stages. Ordinary video scans defer preview encoding to the separate backfill queue; a forced scan can process the preview inside the scan. Video rows and posters can appear before their optimized MP4s. One overall scan scope runs at a time and other scopes queue. Pausing blocks new admissions after existing work reaches a suitable point. The dashboard can skip individually guarded operations. Default guarded storage timeout is 45 seconds, and the general processing stage timeout is ten minutes. Preview stage deadlines depend on the recipe. Four or more canceled operations still waiting on the OS can trigger a storage-unresponsive stop, because canceling a JavaScript wait cannot release all blocked kernel operations.
4. Scanner workers use observed affinity, CPU quota, cpuset and effective RAM. The formula takes up to 64 effective cores before an optional 2× multiplier and reserves RAM for app caches and 512 MiB headroom before budgeting 384 MiB per worker. <code>PROCESSING_CONCURRENCY</code> is an additional limit. Default concurrent source readers are capped at four, with an explicit <code>SCAN_READ_CONCURRENCY</code> override within effective bounds. Coordinator presets affect scheduled processing, reserve a route for eligible foreground work and limit heavy work to one concurrent task. Preview backfill shares coordinator capacity.

### Cache layers

- Source playback checks Node RAM and persistent block storage before reading matching blocks from the original. Blocks are 1 MiB. Small requests below 16 KiB normally avoid read-ahead except for a request that covers the whole file. At most 16 block writes can be pending and new writes require more than 1 GiB free plus pending-write allowance. The viewed-source disk implementation has a free-space guard and no active disk LRU eviction.
- The process memory cache maintains a recency-based map, a 65,536-entry ceiling and trims under pressure. Its default ceiling is the smaller of one quarter of effective remaining memory and 8 GiB, subject to leaving 1 GiB and taking no more than half of available memory. <code>MEDIA_CACHE_RAM_MIB</code> is constrained by the headroom limits. Node avoids an extra duplicate RAM copy of derivatives when the derivative filesystem is already tmpfs.
- <code>CACHE_MAX_BYTES</code> defaults to zero, which disables managed derivative eviction. With a positive budget, periodic sweeps examine <code>preview-timeline</code>, <code>preview</code> and <code>playback</code> and skip leased or newly used files. This budget does not cover the catalog, posters, still-photo output or viewed-source blocks. With a managed derivative cache, successfully prepared but evicted previews are replenished on demand. The server verifies source identity before and after encoding and promotes completed staged output.

### API groups

| API | Responsibility |
| --- | --- |
| <code>/</code>, <code>/:id</code>, <code>/api/login</code>, <code>/api/logout</code>, <code>/api/setup</code> | Browser shell, owner setup and authentication. Admin protection applies to catalog and media routes. There are narrow exceptions for authentication, health, public node information and static assets. Mutating POSTs are same-origin gated. Password records use scrypt and sessions use signed HTTP-only cookies. |
| <code>GET /api/items</code>, <code>GET /api/item/:id</code> | Folder-scoped filtering and cursor pagination, with a maximum page size of 120. The detail endpoint can also return a ±12-item neighborhood for the carousel. |
| <code>GET /api/ready-previews</code>, <code>GET /media/:id/:variant</code> | Version-aware preview preparation and readiness, authenticated original/preview/poster/photo delivery, and single-byte-range HTTP streaming. |
| <code>POST /api/items/:id/playback</code>, <code>GET /api/items/:id/playback/video</code>, <code>POST /api/items/:id/resume</code> | Compatible full play and resume position. |
| <code>GET /api/library-status</code>, <code>POST /api/rescan</code>, <code>POST /api/scan-control</code>, <code>POST /api/scan-control/skip</code>, <code>/api/settings/scanning</code> | Saved scan state, scoped scans, pause and resume, cancel one active guarded operation, and scheduling. |
| <code>/api/dashboard</code>, <code>/api/resources</code>, <code>/api/inventory</code>, <code>/api/repairs/control</code>, <code>/api/notifications</code>, <code>/api/library-map</code>, <code>/api/benchmark/*</code> | Resource monitor, shallow inventory, repair queue, scan errors, storage map, and controlled benchmark. |
| <code>/api/host</code>, <code>/api/host/compose</code>, <code>/api/updates/*</code>, <code>/api/folders/*</code>, <code>/api/nodes/*</code> | Optional host-side lifecycle/update/mount tools and separate nodes. |
| <code>GET /api/trash/undo-window</code>, <code>POST /api/trash/delete-original</code>, <code>POST /api/trash/undo</code> | Owner-only retrieval of active undo records, removal from the gallery with a ten-second undo window, and restoration from the pending directory. Original writes require opt-in and a writable media mount. |

Exact catalog list handler from `lib/handlers/api.js`.

~~~js
function itemsHandler(cfg, db) {
  return (req, res) => {
    if (!requireAdmin(cfg, req, res)) return;
    const q = parseQuery(req.url);
    let scope;
    try { scope = galleryScope(db, q.folder, q.subfolder); }
    catch (error) { return sendJson(res, error.status || 400, { error: error.message }); }
    const { folder, folderPath } = scope;
    const { items, nextCursor, total } = db.query({ ...q, folderPath });
    sendJson(res, 200, {
      items: items.map((i) => publicItem(i, cfg)),
      nextCursor,
      total,
      ...(q.includeMetadata ? db.filterOptions(folderPath) : { albums: [], creators: [], objectClasses: [] }),
      folders: folders(db),
      folder: folder?.id || null,
      isAdmin: true,
    });
  };
}
~~~

## 4. Media processing and HTTP delivery

### Photos and thumbnails

The scanner dispatches by media type and records completed stages independently. `basic` extracts metadata and generates photo thumbnails or video posters. Photos also have a `preview` stage that builds larger still representations. `analysis` runs the configured recognition features against an original or derived image as appropriate. Video-preview backfill can work separately from the indexing scan. A new video can be in the catalog with a poster before its highlight is ready. The scanner stages generated files, promotes completed derivatives, and updates the catalog with the processing state and the recipe for each stage. [Scanner stages](../lib/scanner.js#L1040) · [Preview backfill](../lib/preview-backfill.js#L126)

ImageMagick reads the first image, applies EXIF orientation, and reports the oriented dimensions, EXIF date, and camera metadata. It decodes a source for each batch of sizes and clones it for the outputs within that batch. The configured values bound both dimensions through `WxW>` and avoid enlargement. Each derivative is stripped of metadata. PNG, GIF, and WebP inputs get PNG still derivatives. Other input extensions get JPEG derivatives, with quality 82 for thumbnails and 88 for larger photos. A first-frame thumbnail represents a GIF in the grid, while the viewer requests the animated original. The one-pixel color sample is used for the placeholder and related UI. Defaults are 320, 640, and 960 for photo thumbnails and 1280 and 2048 for large stills. [Photo processing](../lib/media-photo.js#L21) · [Photo derivative generation](../lib/media-photo.js#L81) · [Sizing configuration](../lib/config.js#L181)

Excerpt from `lib/media-photo.js` showing the exact fit and write behavior:

```js
  const args = [`${srcPath}[0]`, '-auto-orient'];
  for (const { width, path } of made) {
    args.push('(', '+clone', '-resize', `${width}x${width}>`, '-strip');
    if (ext === '.jpg' || ext === '.jpeg') args.push('-quality', String(quality));
    args.push('-write', path, '+delete', ')');
  }
  await runImageMagick([...args, 'null:']);
```

### Video posters and preview profile

FFprobe supplies duration, rotation, display dimensions, frame rate, codecs, color metadata, and audio/subtitle counts. The video processor excludes attached pictures when choosing the indexed video stream. Posters use the first actual video stream in FFmpeg and sample at `min(1 second, 10% of duration)` when the source is longer than half a second. The default width targets are 480 and 960, with no enlargement. A split filter branches a single sampled frame into all requested output sizes. [Video probe and poster implementation](../lib/media-video.js#L67) · [Metadata and poster timing](../lib/media-video.js#L151)

There is one configured optimized preview recipe per item/version. The browser can select that file or the original. Responsive poster and photo sizes are independent of the video playback source.

| Source duration | Optimized preview |
| --- | --- |
| Unknown or nonpositive | First 5 seconds |
| Up to 30 seconds | Whole clip |
| Over 30 through 60 seconds | First 30 seconds |
| Over 60 seconds | Five-second segments spaced across the runtime. Targets roughly one sample per 30 source seconds, with at least two segments and a default cap of 36. |

The long-clip planner distributes sample positions from the initial offset to the last eligible start before the end margin. These are evenly spaced positions and can differ from exact 30-second boundaries. The default output width cap is 640 pixels and the default frame-rate cap is 60. The output FPS target clamps the indexed frame rate to 1 through the configured cap, with a 30 FPS fallback when source FPS is unknown. Each file is a muted H.264 MP4 with `+faststart`. Software uses libx264, CRF 20, the `fast` preset, two encoder threads, and a 30-frame GOP. Intel Quick Sync is selectable and probed before use, with software fallback if unavailable or an encode fails. FFmpeg handles up to four separate source inputs per batch. Larger recipes encode parts sequentially and join them using the concat demuxer with stream copy. The final cache key includes the item ID and a truncated SHA-256 of source version and recipe settings. [Sampling and identity](../lib/preview-recipe.js#L5) · [Encoding batches](../lib/media-video.js#L86) · [H.264 encoder](../lib/video-encoder.js#L31)

Exact selector for the frame-rate target and derivative key, from `lib/preview-recipe.js`:

```js
function previewFrameRate(tech, cfg) {
  return Math.max(1, Math.min(cfg.videoPreviewFps || 60, tech?.frameRate || 30));
}

function previewFileName(item, cfg) {
  const revision = createHash('sha256').update(JSON.stringify([sourceVersion(item), videoPreviewRecipe(cfg)])).digest('hex').slice(0, 20);
  return item.id + '.' + revision + '.mp4';
}
```

The background pass reads candidates in SQLite pages and rotates between top-level groups. It stores source/recipe-bound receipts and error retry times in `video_preview_backfill`. An evicted file with a successful receipt in a size-managed cache remains eligible for on-demand refill. When a visible clip is missing, the application can request focused preparation through the ready-preview endpoint, with up to four visible preparations tracked at once. The derivative cache coalesces concurrent work by output filename, promotes an already-queued job when needed, checks free space and source identity, writes a staged output, and commits only after the source and catalog version still match. A regular nonempty file is considered preview-ready. Playback-compatibility outputs below have a stronger validation path with hashes and media probes. [Backfill and retry](../lib/preview-backfill.js#L23) · [Visible preparation and cache commit](../lib/derivative-cache.js#L200) · [Readiness API](../lib/handlers/api.js#L74)

### HTTP representation selection and compatibility fallback

The app picks explicit routes and variants. The delivery mode is progressive HTTP file streaming with byte ranges. Photo/poster entries declare `srcset` width candidates so the browser can select a size. The endpoint maps any requested width to the nearest configured variant, defaulting to the largest. The versioned preview URL names the recipe. If a supplied recipe no longer matches, the endpoint returns 409. The optimized grid asks for `requireReady=1`, which responds with a ready file or 503 with `Retry-After: 2`; a non-HEAD request may schedule preparation. A normal GET without that option can wait for the cached preview to be built. [Serialized URLs](../lib/serialize.js#L73) · [Variant handler](../lib/handlers/media.js#L19)

The content endpoint checks the owner session, resolves originals under the indexed library path, and serves originals or generated files from the local filesystem. It supports a single `bytes=start-end`, open-ended, or suffix range through the shared file server. A valid range gets 206 and `Content-Range`, an unsatisfiable parsed range gets 416, and a full response gets 200. The handler honors HEAD without sending bytes. MIME comes from the extension. Media responses use `private, no-store`, including derivatives. Server-side stream readers can use the source/derivative cache independently of HTTP browser caching. [Path checks and range streaming](../lib/serve-file.js#L16) · [Media cache readers](../lib/handlers/media.js#L30)

Exact excerpt from `lib/serve-file.js`:

```js
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let bounds;
    if (range) {
      const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - (Number(range[2]) || 0));
      const end = Math.min(range[1] && range[2] ? Number(range[2]) : stat.size - 1, stat.size - 1);
      if (!stat.size || start >= stat.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
      bounds = { start, end };
    }

    headers['Content-Length'] = bounds ? bounds.end - bounds.start + 1 : stat.size;
    res.writeHead(bounds ? 206 : 200, headers);
    if (req.method === 'HEAD') res.end();
    else await pipeline(reader ? reader(handle, stat, bounds) : handle.createReadStream(bounds), res);
```

The opened video initially uses the original. A live media error in the viewer calls the compatibility service. The client POSTs to `/api/items/:id/playback`, polls up to 180 times at approximately one-second intervals and swaps the video URL to the cached copy after completion. The owner and same-origin guard protects the request. When the source already uses compatible H.264 4:2:0, the job copies the video stream into MP4. Otherwise it encodes to H.264. It copies existing AAC tracks or encodes audio to AAC and drops subtitles. A guard rejects PQ/HLG sources for automatic conversion. The server verifies output dimensions, duration within the configured tolerance, codecs, audio-track count, and source stability, then commits the file and a verification receipt containing source and output hashes. This compatibility job creates a full-length viewing copy, separate from the muted gallery optimizations. [Error-triggered viewer fallback](../public/app.js) · [Client polling](../public/library-tools.js#L345) · [Protected workbench endpoints](../lib/handlers/workbench.js#L129) · [Remux/encode and verification](../lib/playback-service.js#L149)

## 5. Frontend architecture and rendering

### Server shell and catalog requests

The server responds with a small HTML shell. The locked response contains no initial item. An authenticated direct-media URL can embed one serialized record and the normal home route provides the shell for interactive catalog fetching. Plain CSS and JavaScript modules load directly as static assets. `public/app.js` consumes `data-config` and `data-initial` and constructs the interface. Local storage holds browser presentation preferences. Session storage and History state keep per-tab gallery restore points.

The static asset version comes from the server's hash across its static allowlist, with a build revision or package version as template fallback. That keeps JS and styles aligned after deploying an updated image. [Page handler](../lib/handlers/page.js#L6) · [Template](../lib/template.js#L28) · [Static asset hash](../server.js#L186)

Exact shell entry points in `lib/template.js`:

```html
<div id="app" data-config='${jsonForAttr(clientConfig)}' data-initial='${initialItem ? jsonForAttr(initialItem) : ''}'></div>
```

```html
<script src="/player-timeline.js?v=${assetVersion}"></script>
<script src="/app.js?v=${assetVersion}"></script>
```

The client builds `/api/items?` queries with the current filter and order, asks for `total=0` on normal gallery listing, and turns off filter-option metadata after the first page or when mounted-folder browsing is active. The API defaults to 60 items and bounds the requested page size to 1–120. It returns JSON and a next cursor based on the last ID in the page. Folder sort and eligible date sorts use keyset queries. Other cursor continuations can materialize a window-numbered selection. The `loadToken` guard discards responses superseded by a newer view. An observed sentinel, 900 CSS pixels ahead of the viewport, asks for the next page. [Client query](../public/app.js) · [Incremental load](../public/app.js) · [Sentinel](../public/app.js) · [List API](../lib/handlers/api.js#L17) · [Cursor execution](../lib/library-store.js#L333)

Exact sentinel excerpt from `public/app.js`:

```js
  var scrollObserver = new IntersectionObserver(function (entries) {
    if (entries.at(-1).isIntersecting) loadMore();
  }, { rootMargin: '900px' });
```

### Page virtualization and media hydration

The gallery stores loaded page descriptors and their item data. It binary-searches cumulative page heights for the viewport and overscan, and normally mounts no more than 12 page containers, with additional exceptions for the pinned restore page and the page containing current focus. It uses estimates for unmounted page heights and `ResizeObserver` to track actual mounted heights. Measurements above the viewport adjust scroll position to reduce jumps. Unmounting stops tile observers and releases video/image resources. Each retained page still keeps item objects even though its DOM is gone. [Page geometry and mount loop](../public/gallery-window.js#L1) · [Gallery integration](../public/app.js)

Within mounted pages, tiles are hydrated within a 1,000-pixel margin. Images receive `srcset` and `src` via a second observer, normally at a 500-pixel margin and at 100 pixels with Data saver. A 24 MiB estimated decoded-image warm cache retains at most 96 completed nonanimated images outside Data saver. Browser-specific actual image memory can differ from that estimate. [Tile and image observers](../public/app.js)

### Preview lifecycle

A third observer supplies in-viewport video candidates to the controller. Preview autoplay normally uses a cap of eight on desktop and four on phone/tablet browsers. The user can choose up to 64. Data saver disables the preview scheduler and lightweight mode selects optimized preview sources. The controller gives hover/focus precedence among usable visible candidates, keeps already-running visible tiles stable, and fills spare slots by center distance. It starts muted, looping, inline video elements only for admitted tiles. Hidden tabs, gallery restoration and the opened viewer suppress grid previews. When leaving the viewport, a few warm optimized video elements can be retained paused for up to eight seconds. The warm capacity is `min(4, floor(limit / 2), 64 - limit)`. After a startup or waiting timeout of 4.5 seconds, the controller releases a failing slot and retries with increasing delay up to the configured failure cutoff. [Preview cap and controls](../public/app.js) · [Source/visibility wiring](../public/app.js) · [Scheduling rules](../public/preview-controller.js#L9)

The client batches up to 120 IDs in an abortable readiness request when playback slots cannot be filled. It requests encoded clips through the ready-only path. The preview tile timeline maps elapsed time in the stitched clip back to source timestamps from the per-item plan in the API. Optional browser preview memory caches only complete MP4 responses as Blob URLs. Its individual clip limit is 64 MiB, with no more than two active fill transfers and ten waiting transfers. A fill verifies declared and actual content length and observes the configured shared byte budget. Existing blob URLs remain leased during playback and are revoked when eligible. This cache is separate from the app's server cache. [Ready-preview browser request](../public/app.js) · [Tile playback and feed wiring](../public/app.js) · [Optional browser object-URL cache](../public/preview-memory.js#L9)

Exact attachment excerpt from `public/app.js`:

```js
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    video._streamItem = item;
    video._previewOptimized = optimized;
    tile._video = video;
    var lease = optimized && previewMemory.take(source);
    if (lease) video._previewMemoryLease = lease;
    video.src = lease?.url || (optimized ? fetchablePreviewUrl(source) : source);
```

### Opening a photo or video

Opening a tile invokes the independent viewer and suspends gallery playback. The browser records the current gallery restore point, updates History and asks the item endpoint for adjacent items using the same filters and order. Carousel mode requests up to 12 entries on either side, mounts a bounded set of side previews, and renders a synchronized filmstrip. The viewer sets the frame aspect ratio from indexed dimensions, then corrects it from native media dimensions. Photos choose the full responsive variant or original as appropriate. The focused video performs an autoplay attempt using the saved player audio preferences, and seeks to an eligible saved resume point when its metadata arrives. Browser autoplay constraints still apply. Source access, optional remux/encode and native playback all remain separate from the gallery preview route. [Viewer render and navigation](../public/app.js) · [Item neighborhood API](../lib/handlers/api.js#L105) · [Carousel window](../lib/library-store.js#L349) · [Carousel implementation](../public/carousel.js)

Exact core tile creation from `public/app.js`. The gallery window calls this function for items in each mounted page.

~~~js
  function addTile(item, parent, restoreCursor) {
    var tile = el('li', { class: 'tile', tabindex: '0', role: 'button', 'aria-label': 'Open ' + item.filename, 'data-item-id': item.id });
    tile.style.background = item.color;
    tile._item = item;
    tile._restoreCursor = restoreCursor;
    var hoverTimer;
    tile.addEventListener('pointerenter', function () {
      hydrateTile(tile);
      hoverTimer = setTimeout(function () { if (tile.isConnected) window.StreamActivity.record(item, 'hover'); }, 500);
      if (item.type === 'video' && canHover) {
        previewController.setHovered(tile, true);
        schedulePreviewReadiness(60);
      }
      if (bg) bg.setHoverColor(item.color);
    });
    tile.addEventListener('pointerleave', function () {
      clearTimeout(hoverTimer);
      if (item.type === 'video' && canHover) previewController.setHovered(tile, false);
      dehydrateTile(tile);
    });
    tile.addEventListener('focusin', function () {
      hydrateTile(tile);
      if (item.type === 'video' && canHover) {
        previewController.setFocused(tile, tile.matches(':focus-visible') || Boolean(tile.querySelector(':focus-visible')));
        schedulePreviewReadiness(60);
      }
    });
    tile.addEventListener('focusout', function () {
      if (item.type === 'video' && canHover) previewController.setFocused(tile, false);
      queueMicrotask(function () { dehydrateTile(tile); });
    });
    if (item.type === 'video') {
      tile.classList.add('video-tile');
      if (item._galleryExpanded ?? (randomEnabled ? randomLarge(item.id) : videoScale === '2')) tile.classList.add('tile-expanded');
      if (item._galleryExpanded !== undefined) tile.dataset.manualScale = '1';
    }

    tile.addEventListener('click', function () {
      openLightbox(item, true);
    });
    tile.addEventListener('keydown', function (e) {
      if (e.target !== tile) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      openLightbox(item, true);
    });

    (parent || grid).appendChild(tile);
    applySpan(tile, item);
    tileViewportObserver.observe(tile);
  }
~~~

Exact image hydration excerpt from `public/app.js`. The separate image observer copies the deferred source and source set to the element.

~~~js
    var smallest = lightweightGallery ? item.urls.thumbSrcset?.match(/^(\S+) \d+w(?:,|$)/)?.[1] : null;
    var thumbnail = smallest || item.urls.thumb;
    var retained = takeWarmImage(thumbnail);
    var img = retained || el('img', { class: 'tile-media', alt: '' });
    if (!retained) {
      img.dataset.src = thumbnail;
      if (item.isAnimated) img.dataset.animated = 'true';
      if (!lightweightGallery && item.urls.thumbSrcset) img.dataset.srcset = item.urls.thumbSrcset;
      img.addEventListener('load', function () { img.classList.add('loaded'); window.StreamDiagnostics?.thumbnailLoaded(img); });
    }
    tile.appendChild(img);
    if (!retained) lazyObserver.observe(img);
~~~

### Floating timeline and continuous scrub

The timeline is absolutely positioned within the viewer stage. Its device-local placement preference controls the bottom center or one of the four corners. It is transparent by default with a keyboard focus affordance and an optional visible mode. The overlay does not contribute to the stage's flex size or alter carousel fit. The loop cue runs only at a natural playback wrap in the active video and respects the motion preference.

For moving playback, the first seek creates one additional inline video element using the current source. The player coalesces wheel or pointer input into a requested time and prepares one destination at a time. The active element continues presenting picture and sound while the second element seeks. Once the destination can play, the two elements trade roles in place. Where element volume is writable, the destination plays for 70 ms at at most 0.001 volume before a handoff with sound. The visible element uses the saved playback volume. The former active element can overlap at reduced volume for up to 210 ms and fades out before it is reused. Muting, pausing, closing or hiding the viewer stops the retiring audio. Both elements use the same original or compatible playback URL. The staged path spaces promotions by at least 130 ms and releases the spare element when leaving the file. A paused video uses an ordinary seek. If a spare element cannot start, subsequent input is coalesced to one in-place seek after a brief quiet period. Browser buffering, codec cost and autoplay policy still affect handoffs.

The extra decoder and source reads are limited to the open viewer and may increase CPU, memory pressure and byte-range traffic. Compare a single normal playback with a long scrub across uncached positions. Measure time from requested position to first displayed frame, duration of any audio gap, range-request rate and decoder/resource usage. Confirm audible continuity with audio sampling as well as media event logs. [Timeline](../public/player-timeline.js) · [Overlay styles](../public/player-timeline.css) · [Viewer integration](../public/app.js)

## 6. Known costs and review measurements

The first column reflects code behavior. The second column lists measurements for a review rather than observed results from any user's deployment.

| Source-visible risk | Measurement to isolate it |
| --- | --- |
| Node uses synchronous SQLite access. Boot loads catalog items into an in-process map; upserts use transactions with FULL durability. Carousel neighbors can materialize the filtered selection. Some gallery orders, including seeded random, can require a broad sorted selection. | Measure catalog open time, event-loop delay, heap/RSS and query time by collection size and sort. Record p50/p95 for gallery/detail requests and inspect query plans for common orders, searches and carousel. |
| Cold scans walk every directory before full processing and may read all source bytes for hashes. Background FFmpeg, analysis, cache writes and source serving can hit the same physical disk or LAN link. | Test the same fixture mounted locally and on actual storage. Separate discovery vs indexing vs preview-fill time. Record reads/writes, CPU/cgroup throttling, file counts and interactive request tails. Compare browse/balanced/process with a repeatable cold/warm case. |
| Many long videos cause repeated FFmpeg seek/decode and staged-part writes. One ready-preview poll can check up to 120 paths, and missing previews have a four-entry visible preparation cap. | Record ready fraction vs active player count, cache miss frequency, preview queue wait, encode time, time-to-first-frame, and repeated viewport passes. Distinguish browser scheduling, pipeline wait, source reads and decode limits. |
| Original RAM/disk blocks still require initial source resolution, open and stat. Media uses private no-store, and no disk LRU covers viewed-source blocks. RAM snapshots copy and verify whole derivative generations sequentially at defined lifecycle points. | Measure repeat reads at each layer, SSD consumption, startup and graceful stop time and cache pressure across mounted libraries. Track whether valid warm derivatives serve without original-byte reads. |
| The stock Compose limit is 2 GiB; Docker Desktop may expose VM resource limits. GPU recognition support and Quick Sync/Linux render devices have separate prerequisites. | Compare native and container runs with matched media, ports, RAM and CPU; confirm actual cgroup capacity and encoder selection. Profile FFmpeg CPU usage and storage throughput before recommending a runtime migration. |

Use source-observed facts and measured traces separately. Compare current design tuning with proposed architectural changes and quantify how each affects a large cold scan, a warmed restart, and interactive browsing with background jobs. A Rust rewrite can only be evaluated after identifying which measured time belongs to application code, external encoders, device I/O and the browser.

These are paths to measure on representative workloads. The source alone does not show which path dominates a specific installation.

- **Cold discovery and derivatives.** Source identity reconciliation and hashing, photo metadata and resizes, FFprobe, posters, OCR or recognition if enabled, and highlight seeks may compete for storage bandwidth and CPU. Grouped preview backfill, stage reuse, per-item timeouts and coordinator priorities help. Multiple seeks and full or partial rereads can still dominate on slow or remote media mounts. Measure cold indexing separately from an already-indexed library. [Scanner reconciliation](../lib/scanner.js#L776) · [Preview encoding](../lib/media-video.js#L86)
- **Query and JSON cost.** Ordinary scrolling skips the count query and common cursor paths avoid a positional window. Shuffle uses a seeded hash sort, text search examines multiple catalog and JSON-derived fields, and activity order can join activity tables. Viewer index/neighborhood queries can calculate rank over a large filtered result even though they return few entries. SQLite calls and JSON serialization are synchronous in the request path. Track per-query timing and inspect query plans for the largest collections and filters before changing indexes. [Catalog selection](../lib/catalog.js#L157) · [Pagination and neighborhood SQL](../lib/library-store.js#L333) · [JSON serialization](../lib/handlers/api.js#L43)
- **Virtualized DOM still retains catalog data.** Rendering is bounded by the page window, but descriptors and serialized item data accumulate with continued scrolling. Resizing revisits loaded descriptors, and item restoration searches loaded pages before attaching the target. Test long sessions and resize or density changes with heap snapshots and long-task timing. [Loaded descriptors and resize](../public/gallery-window.js#L90)
- **Decoder and browser network load.** Preview limits refer to slots, and some may be buffering rather than presenting frames. Simultaneous decoders, compositing, available browser video acceleration and range traffic can limit effective throughput. The optional in-memory fill fetches a complete file after a preview starts if a Blob URL was not already available, which can raise traffic on first play despite improving revisits. Original-preview mode can increase network and decode load compared with the 640-pixel default optimized profile. [Preview stats and lifecycle](../public/preview-controller.js#L121) · [Browser cache fill](../public/app.js)
- **Cache misses and compatible playback.** A cold optimized preview requires random source reads and encoding. A cold full-length compatible copy can require transcoding and source/output hashing, which has a different latency profile from reading an original or a warm derivative. Ready-only preview requests avoid holding a visible slot waiting for encoding but can display a static poster while the clip is pending. Compare first-frame timing for original playback, compatible remux, compatibility encode, and warm cache replays. [Derivative lookup and commit](../lib/derivative-cache.js#L212) · [Compatibility verification](../lib/playback-service.js#L187)

### Reproducible comparison

Measure cold import, already-indexed startup, first browse with no previews ready, and repeat browse with warm derivatives separately. Use the same catalog and codec mix for each run. Compare the same host under direct Node, Docker, and the optional Caddy route with matching CPU and RAM budgets. Capture media source and cache location, browser/version, video dimensions and codecs, active preview cap, and cache state. Include time to first picture, preview startup and failure rates, p95 frame interval, dropped frames, range round trips, event-loop delay, cgroup throttling and storage throughput.

Use **Dashboard → Machine benchmark** for the app's sampled host/network diagnostics and **Options → Playback** for the browser playback check. Preserve their workload and sampling limits when interpreting results. [Benchmark methodology](BENCHMARK.md) · [Performance operation notes](PERFORMANCE.md)

## Appendix. HTTP excerpts and exact repository configurations

The source excerpts and configurations below come from the checkout. The Compose files are repository defaults/examples, with placeholder variables intact.

**Server access and router dispatch** from <code>server.js</code>.

~~~js
  const publicRead = req.method === 'GET' && (pathname === '/health' || pathname === '/api/node-info');
  const publicAuth = req.method === 'POST' && ['/api/login', '/api/setup', '/api/logout'].includes(pathname);
  if (!publicRead && !publicAuth && !isAdmin(req, cfg)) {
    if (req.method !== 'GET' || pathname.startsWith('/api/') || pathname.startsWith('/media/')) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Sign-in required' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderShell(cfg, { locked: true }));
    return;
  }

  const match = router.match(req.method, pathname);
  if (!match) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
    return;
  }
~~~

**Preview readiness and bounded preparation** from <code>lib/handlers/api.js</code>.

~~~js
function readyPreviewsHandler(cfg, db) {
  return async (req, res) => {
    if (!requireAdmin(cfg, req, res)) return;
    const params = new URL(req.url, 'http://localhost').searchParams;
    const ids = params.getAll('id').slice(0, 120);
    const candidates = [];
    for (const id of new Set(ids)) {
      const item = db.get(id);
      if (!item || item.availability === 'missing' || item.availability === 'offline') continue;
      const url = videoPreviewUrl(item, cfg);
      if (url) candidates.push({ id, url, item });
    }
    const cache = cfg.derivativeCache;
    if (!cfg.previewBackfill || !cache)
      return sendJson(res, 200, { previews: candidates.map(({ id, url }) => ({ id, url })) });
    const checked = await Promise.all(candidates.map(async candidate => {
      const file = join(cache.root, 'preview', previewFileName(candidate.item, cfg));
      return { ...candidate, file, ready: await cache.ready(file) };
    }));
    const previews = checked.filter(entry => entry.ready).map(({ id, url, item }) =>
      ({ id, url, timeline: planPreview(item.duration, cfg.previewMaxSegments) }));
    let wanted = Math.min(64, Math.max(0, Number(params.get('limit')) || 0)) - previews.length;
    for (const entry of checked) {
      if (wanted <= 0 || res.destroyed) break;
      if (entry.ready) continue;
      if (cache.preparePreview(entry.file, entry.item)) wanted--;
    }
    sendJson(res, 200, { previews });
  };
}
~~~

**Segment sampling and recipe identity** from <code>lib/preview-recipe.js</code>.

~~~js
function planPreview(rawDuration, maxSegments = 36) {
  const duration = Number(rawDuration);
  if (!Number.isFinite(duration) || duration <= 0) return [{ start: 0, duration: CLIP_SECONDS }];
  if (duration <= SHORT_SOURCE_SECONDS) return [{ start: 0, duration: Math.min(duration, SHORT_PREVIEW_SECONDS) }];
  const count = Math.max(2, Math.min(maxSegments, Math.floor(duration / SAMPLE_INTERVAL_SECONDS)));
  const offset = Math.min(10, duration * 0.10);
  const margin = Math.min(5, duration * 0.05);
  const step = Math.max(0, duration - offset - margin - CLIP_SECONDS) / (count - 1);
  return Array.from({ length: count }, (_, index) => ({
    start: Number((offset + index * step).toFixed(3)), duration: CLIP_SECONDS
  }));
}

function videoPreviewRecipe(cfg) {
  return JSON.stringify([RECIPE, cfg.videoPreviewMaxWidth, cfg.videoPreviewFps, cfg.previewMaxSegments, cfg.videoEncoder]);
}
~~~

**Dockerfile**

~~~dockerfile
FROM node:24.22.3-bookworm-slim

RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      "/opt/yarn-v${YARN_VERSION}" \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg imagemagick libimage-exiftool-perl tzdata ldap-utils ca-certificates \
    python3 python3-opencv python3-numpy \
    tesseract-ocr tesseract-ocr-eng \
    libheif1 libmagickcore-6.q16-6-extra \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ARG VIDSTREAM_REVISION=unknown
ENV VIDSTREAM_REVISION=$VIDSTREAM_REVISION
LABEL org.opencontainers.image.revision=$VIDSTREAM_REVISION

ARG INSTALL_INTEL_VIDEO_DRIVER=false
RUN if [ "$INSTALL_INTEL_VIDEO_DRIVER" = "true" ]; then \
      apt-get update && apt-get install -y --no-install-recommends intel-media-va-driver i965-va-driver && \
      rm -rf /var/lib/apt/lists/*; \
    fi

ARG INSTALL_AI_STACK=false
ARG AI_ACCELERATOR=cpu
RUN if [ "$INSTALL_AI_STACK" = "true" ]; then \
      apt-get update && apt-get install -y --no-install-recommends python3-pip && \
      rm -rf /var/lib/apt/lists/* && \
      pip install --no-cache-dir --break-system-packages "typing_extensions>=4.10.0" filelock && \
      if [ "$AI_ACCELERATOR" = "cuda" ]; then \
        pip install --no-cache-dir --break-system-packages torch --index-url https://download.pytorch.org/whl/cu128; \
      else \
        pip install --no-cache-dir --break-system-packages torch --index-url https://download.pytorch.org/whl/cpu; \
      fi && \
      pip install --no-cache-dir --break-system-packages ultralytics; \
    fi

COPY package.json package-lock.json server.js LICENSE ./
COPY lib ./lib
COPY public ./public
COPY scripts ./scripts

RUN mkdir -p /media/original /app/.cache

ENV MEDIA_DIR=/media/original
ENV CACHE_DIR=/app/.cache
ENV PORT=4000
ENV HOST=0.0.0.0
ENV VIDSTREAM_DOCKER=1

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
~~~

**docker-compose.yml**

~~~yaml
services:
  stream:
    build:
      context: .
      args:
        INSTALL_AI_STACK: ${STREAM_AI_STACK:-false}
        AI_ACCELERATOR: ${STREAM_AI_ACCELERATOR:-cpu}
        INSTALL_INTEL_VIDEO_DRIVER: ${STREAM_INTEL_VIDEO_DRIVER:-false}
    restart: unless-stopped
    security_opt:
      - no-new-privileges:true
    ports:
      - target: 4000
        published: "${STREAM_HTTP_PORT:-80}"
        host_ip: "${STREAM_HTTP_BIND:-127.0.0.1}"
    volumes:
      - stream-cache:/app/.cache
      - stream-data:/app/data
      - stream-originals:/app/originals
    environment:
      PORT: "4000"
      HOST: "0.0.0.0"
      URL: "${URL:?Run bash ./Start-Here.sh or Start-Here.bat for guided setup. For manual Compose, set URL in .env.}"
      MEDIA_DIR: /media/original
      CACHE_DIR: /app/.cache
      DATA_DIR: /app/data
      ORIGINALS_DIR: /app/originals/original
      STREAM_MEDIA_PATH: ""
      STREAM_ORIGINALS_PATH: ""
    env_file:
      - .env
    mem_limit: ${STREAM_MEM_LIMIT:-2g}
    memswap_limit: ${STREAM_MEM_LIMIT:-2g}

  cloudflared:
    image: cloudflare/cloudflared:latest
    command: tunnel --no-autoupdate run
    depends_on:
      - stream
    restart: unless-stopped
    environment:
      - TUNNEL_TOKEN=${CLOUDFLARE_TUNNEL_TOKEN:-}
    profiles: ["tunnel"]

  rclone:
    image: rclone/rclone:latest
    restart: unless-stopped
    cap_add: ["SYS_ADMIN"]
    devices: ["/dev/fuse"]
    security_opt: ["apparmor:unconfined"]
    volumes:
      - ./rclone.conf:/config/rclone/rclone.conf:ro
      - rclone-vfs-cache:/cache
    command: >
      mount remote:path /data
      --allow-other
      --vfs-cache-mode full
      --vfs-cache-max-size 20G
      --vfs-cache-max-age 72h
      --dir-cache-time 1h
      --read-only
    profiles: ["remote"]

volumes:
  stream-data:
  stream-cache:
  stream-originals:
  rclone-vfs-cache:
~~~

**docker-compose.https.yml**

~~~yaml
services:
  stream:
    ports: !reset []
    environment:
      URL: "https://${STREAM_TLS_HOST:?Set STREAM_TLS_HOST to the certificate hostname.}"
      TRUST_PROXY: "1"

  https:
    image: caddy:2.11.7-alpine
    restart: unless-stopped
    security_opt:
      - no-new-privileges:true
    depends_on:
      stream:
        condition: service_healthy
    environment:
      STREAM_TLS_HOST: "${STREAM_TLS_HOST:?Set STREAM_TLS_HOST to the certificate hostname.}"
    ports:
      - target: 80
        published: "80"
        host_ip: "${STREAM_TLS_BIND:-127.0.0.1}"
      - target: 443
        published: "443"
        host_ip: "${STREAM_TLS_BIND:-127.0.0.1}"
    volumes:
      - type: bind
        source: "${STREAM_TLS_CONFIG:-./deploy/Caddyfile}"
        target: /etc/caddy/Caddyfile
        read_only: true
        bind:
          create_host_path: false
      - type: bind
        source: "${STREAM_TLS_CERT_DIR:?Set STREAM_TLS_CERT_DIR to the private directory containing fullchain.pem and privkey.pem.}"
        target: /run/vidstream-tls
        read_only: true
        bind:
          create_host_path: false
~~~

**deploy/Caddyfile**

~~~caddyfile
{
	admin off
	auto_https off
}

http://{$STREAM_TLS_HOST} {
	redir https://{$STREAM_TLS_HOST}{uri} 308
}

https://{$STREAM_TLS_HOST} {
	tls /run/vidstream-tls/fullchain.pem /run/vidstream-tls/privkey.pem
	reverse_proxy stream:4000
}
~~~
