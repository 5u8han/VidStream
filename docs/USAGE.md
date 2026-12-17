# Your VidStream guide

Pick a folder, let the previews get ready, and browse. The controls below are
there when you need them. Your files stay on the storage attached to the
VidStream machine you opened.

Installing for the first time? Start with [Start-Here](STARTER.md). Looking
for a terminal command? Use the [command reference](COMMANDS.md).

## First visit

1. Open the address printed by Start-Here. On the host itself, local-only
   access usually opens at `http://127.0.0.1/`. With LAN access, use the host
   address you chose during setup.
2. Enter the one-time owner setup code from the launcher or server log.
   Choose a passphrase between 10 and 256 characters. On this installation,
   that passphrase is what you'll use the next time you sign in. Use the eye
   icon to check your entry, then press **Enter** or select the arrow to sign in.
3. Choose **Enter Library** or press **Enter**. Let the first scan run. New items appear as their first processing stage
   finishes. Open Dashboard if you want to see the current files and progress.

An existing installation keeps its owner account with its persistent data.
If you configured an environment password or LDAP, use that sign-in. Keep
setup codes and logs private. [Access and privacy](../SECURITY.md)

### Choose a start page

Open **Options → Gallery → Layout → Start page**. Each browser remembers
its own choice for this server. **Enter Library** keeps photos and previews
off the home screen until you click or press **Enter**. It opens the last
valid selection, or **All media** on a new browser. Choose **All media**
or a specific folder here to skip the entrance. A missing start folder
brings back the entrance. Use sign-in to control access to media.

The start page applies when opening the base address. A bookmark to a file
or folder goes straight there after sign-in. To see the entrance again,
open the address without a folder or file at the end.

The tile entrance runs once in this browser after sign-in. Under **Options →
Gallery → Toolbar and effects**, select **Preview countdown** for a harmless
10-second demo. The clock and bar drain together, the digits roll, and the
bubble shakes in the last five seconds. Reduced motion, **Animations and
effects → Off**, Data saver and Lightweight gallery limit motion. Undo uses
the same deadline in every mode.

## The top bar

| Control | Use it for |
| --- | --- |
| VidStream play logo | Play or pause all gallery previews |
| Current folder name | Switch folders, scan one folder, or open Manage folders from the bottom of the list |
| Node | Open saved VidStream machines or expand individual settings in the Node grid |
| Search | Find filenames, folder names, artist labels, and available recognition tags |
| Options | Adjust the gallery and video player. Switch between Gallery and Playback with a tap, a swipe, or the arrow keys on a tab. |
| Settings | Manage library work, host controls, and updates. Press **/** from the gallery to open it. |
| Dashboard | Follow scans, compare the inventory with the catalog, repair files, or open Account and activity in Overview |

When space runs out, additional toolbar controls move into the **…** menu.

In a single-root setup, album and artist selectors can appear when the
catalog has values to choose from. Folder collections and mounted folders
provide the primary navigation in larger setups.

## Your folders, your order

The scanner follows nested directories under the roots you choose. It
recognizes JPEG, PNG, GIF, WebP, HEIC/HEIF, TIFF and BMP photos, plus MP4,
M4V, MOV, WebM, MKV and AVI videos. A folder can also contain documents or
ZIP archives. Those files are skipped. Video playback depends on the codec
inside the file, so two MP4s can behave differently on the same device.

Use **Library** in the top bar to switch folders. **Photos**, **Videos**, and
**Favorites** filter the gallery from the same bar. Click an active filter
again to clear it. VidStream remembers your selection. Refreshing a folder link restores the folder and the
gallery location from that tab. Refreshing an open photo or video restores
the viewer too. Closing it returns you to the saved gallery position.

Very deep gallery positions restore from a nearby page of catalog records.
Use **Start of folder** if you want to jump back to the beginning. Per-tab
position checkpoints clear on sign-out.

Open **Folders → Manage folders** on a guided installation. **Browse host** shows folders on the machine running Docker. It works from a remote browser, including when the host runs headless Ubuntu. On Linux it finds mounted drives under `/mnt`, `/media`, and your `/run/media` folder, plus mounted SMB, NFS, and SSHFS shares. On macOS it finds mounted volumes. On Windows it lists mapped network, removable, and secondary fixed drives. Existing library folders, standard personal media folders, and previously approved media trees also appear.

On a machine with a graphical desktop, **Choose on host desktop…** opens its native folder dialog. If you are visiting from another computer, the dialog appears on the Docker machine. Choose a dedicated folder there to make it available in the web picker. On a headless host with a custom mount point outside the listed trees, Start-Here's **Allow a directory in the web folder picker** can approve that parent once.

Add, reorder, or remove folders in the draft. Folder order controls the picker. Each viewer chooses a start page. **Update Docker to load folders** lights up when your selection changes. It validates and saves the configuration, restarts this gallery, and waits for it to become healthy. Playback pauses briefly. Removing a folder from the list leaves its files on disk. To permit file changes for deletion or on-disk favorite tags, enable **Allow deletion and disk favorite tags** and apply the same button. The host and NAS account also need write permission.

For a manual single-root setup, **Folders → Manage folders** can name shortcuts
inside that root. Enter paths relative to the mounted media directory.
A shortcut filters the catalog. A Docker mount determines which host files
the app can access. [Folder shortcuts](FOLDERS.md)

### Take your folder list to another machine

Open **Library → Manage folders → Export host folder CSV**.
The first row contains `host_path`. Each following row contains one absolute
path on the Docker host, in dropdown order. Edit the paths if your destination
uses different drive letters or mount points. The list sets the folder order.

Choose **Import folder list** on the destination. You can use the exported CSV or a UTF-8 `.txt` file with one absolute host path per line. Review the draft, then choose **Update Docker to load folders**.
Import replaces the draft list. The draft stays available if you close and
reopen the panel in the same tab. Saving a shorter list removes those
mounts from the next deployment and leaves the files on their drives. The host
checks new paths against the available host media locations.

Single-root installations can export and import named **shortcuts** in the same
tab. That CSV has two columns, `menu_name` and `relative_path`. For example,
`Series,Video/Series` adds a **Series** menu entry pointing inside the existing
media root. Choose **Save folder menu** to apply it immediately. Both CSV formats
contain only the folder list. A full installation move also needs the catalog,
configuration, cache, and access to the originals.

## Make the grid feel right

Open **Options → Gallery** to tune this browser’s layout, sorting and folder view.

| Option | What it does |
| --- | --- |
| Media size | Changes the tile size. Press `+` or `-` in the gallery to adjust the same slider. |
| Whole frame / Fill tiles | Shows the full frame or fills the tile by cropping |
| A video's resize control | Makes that individual preview larger |
| Randomly enlarge videos / Reshuffle | Adds a mixed-size arrangement across the grid |
| Browse by folder | Groups media by its actual folder. A slim divider shows each relative path. Choose a subfolder to include it and its descendants, or choose Parent folder to move up. |
| Sort order | Chooses newest, oldest, filename order, shuffle, and other available views |
| Favorites | Shows media you favorited, including items already pinned or bookmarked |
| Faces, Pets, Text | Filters to available local recognition results |
| Dates and resolution | Filters by media/import dates, date range, or minimum resolution |
| Saved views | Saves the current filter and sort choices in this browser |
| Pin to toolbar | Adds a quick action such as shuffle, favorites, or preview pause |

The artist sort opens all media in artist order and clears other gallery
filters. **Recently opened**, **Continue watching**, and **Less-seen shuffle**
use recorded activity. In Continue watching, an opened video seeks to its
saved position.

Open a tile and use **Favorite** in the viewer. Choose **Favorites** in the
toolbar to see those items again. Search can include extracted text and
object tags when those optional features have been enabled and processed.

Open **Settings → Appearance** to choose Light or Dark, select the Original,
Storm, Dune, or Polar palette, adjust the glass, or set the menu and logo animations.
Changes save in this browser. Use **Export profile** and **Import profile**
to move these choices to another browser. Reduced-motion preferences still apply.

## Recommendations and viewing history

Choose **Options → Gallery → Sorting and filters → Sort order → Recommended**.
The ranking favors watch time, views and Favorites. Opens, clicks and hover
time carry less weight. Other items from folders you return to get a smaller
boost. Your current filters still apply. The order stays steady as you
browse. Choose **Refresh recommendations** to start again with a new ranking.

Open a file and choose **Photo/video info** from the viewer menu for its
counts and durations. A pointer click on a tile and opening a file are
separate actions. Opening with the keyboard counts as an open. A hover
starts counting after half a second and includes that initial half second.
Each opening can add one view. A photo must be visible for two seconds.
A video needs three seconds of playback or half its length, whichever comes
first. Pauses, jumping ahead, background tabs without picture-in-picture,
and autoplaying grid previews do not add watch time.

The server saves activity and preferences in its local SQLite database.
Everyone using this installation shares the ranking. Other nodes keep their
own history. Turn off **Dashboard → Overview → Account and activity →
Record media activity** to stop adding new events. Existing totals remain.
Favorites, tile sizes and playback resume positions still work.

## Preview a video before opening it

**Options → Playback → Video previews → Preview source → Optimized** uses the server's
prepared clips. Videos up to 30 seconds loop in full. Videos longer than 30
seconds and up to one minute preview their first 30 seconds. For longer
files, VidStream targets a five-second sample per 30 seconds of source time
and stitches the samples into one muted preview. It spaces the samples
across the video, skipping an opening offset and leaving an end margin.
The default cap is 36 samples.
The segmented bar follows those cuts and the timestamp shows roughly where
you are in the original. Original preview mode streams the source directly.

Visible video tiles play automatically, muted, at up to eight on computers
and four on phones and tablets by default. Hover or keyboard focus gives a
visible tile priority. The gallery keeps posters visible while clips are
being prepared and uses available previews to fill playback slots. It can
briefly retain a few recent buffered clips to make short scroll returns
faster. You can open the full player as soon as a video is in the catalog.
**Dashboard → Overview → Current workload** lists preview preparation
separately from indexing.

| Control | When to use it |
| --- | --- |
| Autoplay previews | Start or pause gallery motion |
| Simultaneous previews | Set a browser-local limit between 1 and 64, depending on how many videos your device can play smoothly |
| Lightweight gallery | Use smaller existing posters and fewer visual effects |
| Data saver | Reduce autoplay and delay image loading. The page reloads to apply it. |
| Browser preview memory | Reuse recently played optimized clips in this tab, with Off through 2 GiB choices and a 64 MiB per-file cap |
| Check playback smoothness | Measure what the current browser is doing |

New browsers start with a 1 GiB preview-memory budget. Previously enabled
memory caching also starts at 1 GiB, while an existing Off preference stays
off. The budget fills as you browse. Browser memory is on the device you're
watching from. Closing the tab releases it. The server has a separate cache
on its own SSD or optional RAM storage. [Cache guide](PORTABLE_CACHE.md)

Optimized clips can play at the source frame rate up to 60 fps. The server
prepares the media, and the viewing device decodes and displays it. Network,
storage, and decoder load can affect playback. The gallery releases distant
media elements as you scroll. [Performance guide](PERFORMANCE.md)

## Customize the toolbar

Scroll down to leave a centered icon dock pinned to the top of the gallery.
Hover over a control with a mouse to see its label. Scroll back to the top
for the full toolbar. **Settings → Toolbar** lets you keep the full toolbar,
choose the compact controls, and turn hover labels off. Set glass refraction
under **Settings → Appearance**. The logo toggles gallery previews and the
volume control sets the full player's saved volume.

Press **B** to switch the bottom status dock between **Always visible** and
**Auto-hide**. The same preference lives in **Settings → Toolbar → Status dock**.
Hover over or activate the bottom handle to show the dock. In the carousel,
the filmstrip stays available.

Enable **Options → Playback → Video previews → Hover enlargement** for
a slight zoom on the tile under your mouse. It keeps the gallery layout
in place and respects reduced motion and lightweight mode.

## Open the full viewer

Select a tile to open a photo or video. **Previous** and **Next** switch items.
**Escape** closes the viewer. **Play slideshow** advances photos and continues
after a video ends. Double-click to zoom or pinch on touch screens, then drag
to pan.

The scrubber is invisible by default. Swipe, drag, or scroll along the lower
center of the viewer to seek. Press **I** to show or hide the scrubber and
playback information together. Change the location under **Options → Playback
→ Video player**. Play, pause, and mute are also in
the viewer's **More** menu. VidStream keeps playing while it prepares the next
position. If the browser blocks a second player, it seeks once when the gesture
ends. Swiping unzoomed media away from the scrubber moves between items.

**Video player** also holds the saved playback speed and arrow-key seek step.
When the browser supports it, use **Picture-in-Picture** there to open a
floating system window for the current video.

Use the loop button to repeat the open video. Set **Loop visual** to Gradient
swipe, Swoosh, Fade, or Off. **Loop sound** is independent and offers Boop,
Pop, or Swoosh. Both settings are in **Options → Playback → Video player**.
Slideshows continue to advance.
VidStream keeps volume and mute settings across videos and tabs for this
browser and server address. Use the device's volume buttons if the browser
uses system volume. Playback positions stay in the server catalog.

| Key | Action in the viewer |
| --- | --- |
| `C` | Toggle carousel mode |
| `M` | Mute or unmute the video |
| `F` | Toggle fullscreen for the open media |
| `Space` | Play or pause the video |
| `←` / `→` | Seek up to the configured step, 3 seconds by default. Short clips use a smaller step. |
| `↑` / `↓` | Change the saved player volume by 5 percentage points |
| `N` / `P` | Open the next or previous item |
| `S` | Shuffle the selected library folder while keeping the current media open |
| `/` | Open Playback options |
| `D` | Remove the current file, if enabled. Undo is available for ten seconds. |
| `L` | Add or remove the current item from Favorites |
| `B` | Toggle automatic hiding of the bottom status dock |
| `T` | Cycle Clean, Controls and Details |
| `I` | Show or hide the scrubber and playback information |

Press **F** from the gallery to toggle fullscreen for the entire app or **S**
to shuffle that library folder again. Active media filters still apply.
Press **Tab** to open the folder list. **Tab** and **Shift+Tab** move through
the folders and **Enter** opens the focused folder. Use the arrow keys in the
gallery to highlight a media tile, then **Enter** to open it. Middle-click a
photo or video to enlarge it or return it to normal size. Each manual choice
overrides random sizing and survives refreshes. A single-column layout may
have no extra width to show the difference. **Space** controls playback even after a toolbar
button receives focus. Open **WASD** in the toolbar or **Options → Shortcuts**
for the full list.

The viewer has one **Favorite** button. Items previously starred, pinned,
or bookmarked also appear in Favorites. Removing an item from Favorites
clears its saved flags.

When media writes are enabled, changing a Favorite also updates a disk flag.
On macOS, look for the red **VidStream Favorite** tag in Finder. A guided Docker
installation uses its connected macOS host helper to update Finder tags. On
Linux, the flag is the `user.vidstream.favorite` extended attribute. Filesystems
without suitable metadata support use `.vidstream-favorites` beside the file.
VidStream removes its own flag when you unfavorite and keeps other Finder tags.
The viewer reports if it saved the Favorite in VidStream but could not update the disk flag.

The full player tries the original source. If the browser rejects it,
VidStream can prepare a compatible copy in the host cache. A failed copy
appears in **Dashboard → Media repairs** for review and retry.

Open **Info** for metadata, technical details, and the permanent media ID.
**Stats for nerds** shows available resolution, frame, buffering, and playback
source details. You can enable it by default and set the viewer's background
blur under **Options → Playback → Video player**.

### Browse in carousel mode

Press **C** in the gallery to open the focused or first visible item in
the carousel. Use the carousel button in the viewer or press **C** again
to return to the regular viewer. **Options → Playback → Carousel** keeps
your preferred mode and layout on this device.

Choose **1**, **3**, or **5** items on the stage. The center keeps its original
aspect ratio and uses the full space it can fit. Neighboring items crop to fill
the side space. When space is tight, use the filmstrip to reach the other items.
Adjacent videos play muted optimized previews when available. **Data Saver**
keeps them as posters.
The status dock puts the filmstrip in the middle, with library totals and
activity on either side. Playback statistics appear there when enabled.
Click a side item or a filmstrip thumbnail to move it to the center. The
filmstrip follows your current folder, filters, and sort order. **N** and
**P** move through the same order, as do the arrow keys when the filmstrip
has keyboard focus.

### Delete media and review old Trash

Press **D** or select **Delete** in the viewer. The file leaves the gallery
immediately. Select **Undo** in its bubble within ten seconds to restore it.
Each deletion has its own countdown and button. The timer keeps running while
you browse or refresh, and the bubble changes color and shakes in the last
five seconds. Reduced-motion settings keep the timer and color cues visible.
Files become eligible for permanent deletion after the Undo window. This uses
the media drive directly and requires filesystem support for hard links.

Moving or remounting a drive, or changing a file tag, can change the recorded
identity of an unchanged file. In that case VidStream verifies only the file
you selected against its indexed SHA-256. If the bytes changed, use
**Info → Rebuild this preview**, wait for the single-file repair, then reopen
the item before deleting. A confirmed missing original is removed from
gallery results and its catalog identity stays available if the file returns.
An offline or replaced mount keeps its saved entries.

Notices, errors and playback diagnostics stack beside Undo in the lower-right
corner. Detailed scan issues stay in the dashboard.

New guided installations enable deletion and disk tagging on chosen media mounts.
On an existing guided installation, change **Allow deletion and disk favorite tags**
in **Folders → Manage folders**, then choose **Update Docker to load folders**.
On manual Compose, set `MEDIA_TRASH_ENABLED=1` in its `.env` and make the media
binds writable. Recreate the service with its existing storage to apply the change.
The host account and filesystem must also allow the write.

**Dashboard → Trash** still lists files moved there by older versions.
Choose **Restore** to put one back or **Delete permanently** to remove it.
VidStream skips existing `.vidstream-trash` directories during indexing.
File changes wait for indexing and media editing to finish. Restore protects
an existing file at the target path. If your filesystem lacks hard links,
move the file back on the host and then choose **Restore** again to update
the catalog. Previous backups or cached copies can still contain media data.

## Scan at your own pace

An empty gallery offers **Scan library now**. The folder menu has **Scan**
buttons for individual folders. Its **ⓘ** control shows the last scan time,
outcome, and counts.

**Dashboard → Scan activity** shows the current phase, worker limits, active
paths, elapsed times, and recent operations. **Pause indexing** lets current
operations finish and stops starting new scan operations. **Resume indexing**
continues that scan while the app remains running. A container restart ends
the live scan and retains completed work already saved to the catalog and
cache. Server logs are at the bottom of Dashboard.

Open **Settings → Library work → Indexing schedule** to choose the behavior for this server.

| Setting | Choices and timing |
| --- | --- |
| When VidStream starts | Scan media, open the saved catalog, or follow deployment configuration. Applies on the next launch. |
| Watch folders for changes | On, Off, or follow deployment configuration. Starting the watcher can walk the library to register folders. |
| Scheduled rescans | Off, a preset interval, a custom interval, or follow deployment configuration |

Each saved choice lives in the server database. **Use deployment setting**
returns that control to the value supplied by Compose or the environment.
Turning watching on may walk the media folders to register watchers. With
watching and scheduled scans off, start a scan after adding or changing media.

A completed catalog opens after an update when its media roots still match.
New mounts or an older scan signature that cannot be verified can require a
reconciliation pass. Matching files can reuse prior completed processing.
**Refresh metadata & previews** under **Settings → Library work → Background processing** requests a full refresh and can read the original media again.
[Large-library details](PERFORMANCE.md)

## Check what the scanner missed

1. Open **Dashboard → Quick inventory**. Select a folder or all configured
   media, then choose **Count files**. Nested folders are included. The count
   uses filenames and extensions and never decodes the photos or videos.
2. You can close Dashboard while it runs. The latest completed inventory stays
   on this server. After indexing finishes, VidStream compares the saved names
   with the catalog again. **Compare with catalog** repeats just that comparison.
   Run **Count files** again when you need a fresh picture of the drive.
3. Under **Inspect paths**, choose a result and optionally a library root.
   **Download these paths (CSV)** exports the matching relative paths.

An **absent** file can still be waiting for an active scan. An **unsupported**
file, such as a ZIP, counts toward the directory total and is expected to stay
out of the gallery. Check **Unreadable directories** first when totals look too
low. Catalog entries under those directories are marked **Could not verify on disk**.
The report cannot count files below a directory the host could not open.
Hidden entries, ignored archives, and links follow the scanner’s exclusions.

## Fix the files that need attention

**Dashboard → Media repairs** lists failed imports and compatible-copy jobs. To work on a file immediately, enter its path relative to the media mount, including its top-level folder name. On an indexed item, open the player’s **Info** panel to start work on that file directly. The repair worker can run during a scan or while indexing is paused. Requests for a file already being written wait for that file’s active stage. Other folders can continue scanning.
Select a file to open **Repair details**. Use Back, Escape, or your browser's
Back action to return through the pages. General storage and app notifications
stay in Dashboard's Notifications panel.

| Action | What happens |
| --- | --- |
| Repair media | Rechecks one supported source and rebuilds its metadata and cached derivatives |
| Pause repairs | Holds new preview rebuilds and owner-requested playback copies. Each worker finishes the file it already accepted. |
| Resume repairs | Continues the saved queue, oldest first within each repair type. |
| Retry playback copy | Retries a failed compatible-copy job |
| Open media | Opens the indexed item when it is available |
| Copy path | Copies the path relative to the library mount |
| Export recovery list | Downloads a list of unresolved original files for recovery elsewhere |

The queue shows how many files are in progress and waiting. You can add a repair while paused. The catalog saves the pause setting and waiting requests across restarts and full installation moves. If a restart interrupts an active repair, the worker retries that file from the start once repairs are enabled. Normal playback and library indexing have independent controls.

Repair results stay with the issue. A source that still cannot be read or
decoded reports the failure. You can export those originals with the
[one-command recovery downloader](MEDIA_AUDIT.md#export-unresolved-media-failures)
and use your preferred recovery tools.

For a whole-library decode audit, use the separate media-audit tool. Its
optional conversion mode validates a viewing copy before archiving the
original beside it. Read the [audit and repair guide](MEDIA_AUDIT.md) before
running it on a large source collection.

## Manage the Docker host

On a guided installation, **Settings → Host** lets you set RAM, swap,
and network access. Choose **Save to compose.yaml**, then **Apply and restart**
when you are ready to interrupt playback.

Choose **Settings → Host → Restart VidStream** or press **Shift+R** in the
gallery or viewer to restart the running service. Confirm the restart and leave
the tab open. VidStream refreshes the tab after reconnecting. Use **Apply and
restart** when you want to load saved Compose changes.

To control a stopped gallery, open **Run or move this instance → Open power page**
while signed in. Bookmark that page and save its recovery code privately.
The page runs on the Docker host and stays available when the gallery container
stops. Choose **Start gallery** there when you want the app back. You can also
set a restart delay when stopping the gallery. The host, Docker, and the helper
must be running. After a host reboot, **Start-Here → Start existing VidStream**
reconnects the helper. [Host setup and recovery](STARTER.md)

**Settings → Library work → Storage and backups → Create catalog backup**
prepares a SQLite snapshot you can download while VidStream runs. For a full
move, choose **Host → Run or move this instance → Prepare to move**. Wait for the matching job
to report **READY TO COPY** on the power page or in `.vidstream-host-actions.log`
beside `compose.yaml`. Then copy the saved Compose file and `vidstream-local`
together. Make your original media accessible at the destination.

For a fresh machine, **Prepare a setup file for another machine → Download compose.yaml** makes a template with the selected paths and resource limits. Place it beside Start-Here on the destination, ensure the chosen media paths exist there, and choose **Start existing VidStream**. This creates a fresh installation. Use the full move procedure above to carry over an existing catalog.

## Explore Dashboard

| Area | Use it for |
| --- | --- |
| Folder storage map | Explore nested folders with rectangles sized by indexed media bytes or file count. Click through folders or use the accessible list and breadcrumbs. |
| Artist map | Compare creator groups and explore their media. |
| Benchmark | Measure this browser's connection, available server resources, and cache storage. Download JSON to compare machines. |
| Resource readings | Inspect server CPU, memory, and available I/O or GPU readings. Docker and VM limits can reduce visible resources. |
| Indexed files | Page through cataloged media. |
| Quick inventory | Compare a fresh directory listing with the catalog and export paths that need attention. |
| Recent scans and Server logs | Review outcomes and find current operations or issue paths. |

Storage maps use the catalog. Their totals represent indexed media, so empty
folders, unindexed documents, and cache files fall outside those media totals.
The benchmark recommends starting points for previews and cache capacity.
Run it on the network and viewing device you normally use.
[Benchmark guide](BENCHMARK.md) · [Hardware](HARDWARE.md)

## Connect another machine

Set the main starting instance to **Server** under **Node → Connection settings**.
Enter the other machine's reachable address, choose **Check library**, review
its name and identity, then add it to the switcher. Use **Node** at the top
center to open that machine.

Each instance keeps its own media, catalog, sign-in, history, and cache. Your
browser connects directly to the selected machine. A Node can serve its
existing library and announce itself when optional discovery is enabled.
Change its role to Server if it should add other machines or folders.

Manual addresses work when the network blocks discovery. Each destination
needs to be reachable from your viewing device. [Nodes guide](NODES.md)

## Quick edits, backups, and library tools

**Quick edit** in the viewer provides temporary rotation, brightness, and video
volume. These reset when you change media.

The saved crop/trim workflow needs write access to the source. Preview your
edit, then choose **Save edit & keep original**. It replaces the source with
the edited version and rebuilds previews for that file alone. Mounted
folders keep the original in `.vidstream-originals` beside the media.
Single-root installations keep that archive at the library root.
Read-only mounts can use temporary
viewing controls and edit previews. Include hidden edit archives in your media backups.

Use **Settings → Library work** for maintenance. In **Dashboard → Overview**, expand **Account and activity** for sign-in, viewing history and retention.

| Tool | How to use it |
| --- | --- |
| Background work | Choose Browse comfortably, Balanced, or Process faster to set the background processing budget. |
| Start indexing / Pause indexing / Resume indexing | Starts a library scan, or holds or continues the current scan. Active file operations can finish before the pause takes effect. |
| Pause repairs / Resume repairs | Holds or continues the saved repair queue independently of indexing. Use **Dashboard → Media repairs** to add a file or inspect its result. |
| Refresh status | Shows active, waiting and recently failed background jobs. |
| Measure storage | See how much disk space the indexed originals, database, thumbnails, video clips, and compatible copies occupy, plus the free space on the cache disk. |
| Create catalog backup | Download a consistent SQLite snapshot. Back up source media and complete persistent state separately. |
| File path and artist label | Under **Dashboard → Overview → Indexed files**, expand **File path and artist label**. To reconnect an item that moved, enter its permanent ID from Info and the new relative path. VidStream checks that the file contents match before attaching its history. You can also edit its artist label or clear it to restore the folder label. |
| Activity retention | Choose a cutoff in days and confirm to delete older individual activity events. Cumulative counts and playback positions are retained. |

**Dashboard → Overview → Account and activity → Record media activity** controls viewing-history recording. Expand **Recent viewing activity** in that section to see individual opens and hovers.

The progress bar shows the current indexing phase. Once VidStream knows the file count, the label shows the count and percentage for that phase. During folder discovery, the bar shows how many files it has found so far. Media repairs and host operations show their current action until the worker reports completion. Progress text stays visible with reduced motion enabled.

Optional local recognition can add face/pet presence, OCR text, and duplicate
suggestions. General object tags need the optional recognition stack and
weights. Review [hardware and recognition setup](HARDWARE.md) before enabling
it for a large import. Prepare upscaling or frame interpolation in your own
media tools, then mount the finished files.

For a move to a new host, use **Start-Here → Prepare storage to move**, stop
the old instance, and copy the complete saved state and configuration. Keep
the media's container-relative paths consistent. A separate new node gets its
own state. [Migration guide](PORTABLE_CACHE.md)

## Keep the app current

1. On the machine you want to update, open **Settings → Updates → Check for
   updates**. It compares the running build's commit with the official GitHub
   `main` commit. When they match, your current session carries on.
2. If there's a newer build, choose **Install update**. You can keep browsing
   during the image build. Playback may briefly pause when the server switches
   over. The saved folders, catalog, and cache stay with this installation.
3. When the update finishes, reload your gallery. To do the same update over
   SSH, choose **Update VidStream** in Start-Here on that host.

If Settings can't connect to the update helper, choose **Start existing
VidStream** in the launcher on that machine. Do this once after a host
reboot too. For an older installation without the Updates tab, start with
the one-time upgrade instructions. The browser install option is for guided
Git checkouts using the local starter image. [Update and reconnection guide](STARTER.md#update-an-existing-installation)

## Something feels off

| What you see | Try this |
| --- | --- |
| Empty gallery | Check the host's folder path and Docker mount, then use Scan library now. Check Scan activity for failures. |
| New folder missing | Apply the updated Compose file. Recreating the service loads changed mounts. |
| New media missing | Scan the selected folder, or check your scan schedule. |
| A new highlight takes time to start | Wait for the first encode. Later visits can reuse the single cached preview. |
| Slow grid or stuttering | Use Optimized previews, lower Simultaneous previews or enable Lightweight gallery, and benchmark from that device. |
| Original will not play | Check Media repairs and compatible-copy preparation, then inspect the source codec and permissions. |
| Server hostname refuses the connection | Check the published port, LAN binding, hostname resolution, and host firewall. A loopback listener accepts local connections. |
| Node unreachable | Open its address directly from the same browser/device. Check that machine's port and sign-in. |
| Catalog appears missing after an update | Check the Compose file, project name, and data mounts before starting a fresh import. [Storage reference](COMMANDS.md#compose-files-and-persistent-data) |
| Image pull fails | Check the configured tag and registry access. The default starter can build from its source checkout. |

[Start-Here](STARTER.md) · [Commands](COMMANDS.md) · [Media recovery](MEDIA_AUDIT.md) · [Security](../SECURITY.md)
