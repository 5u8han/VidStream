# VidStream

**Launch Edition · v3.1.0** is the first public launch of VidStream, a photo
and video gallery you run on your own machine. Pick a few folders from your
camera roll, NAS, or external drive. Scroll to see multiple videos preview at
once. For a two-hour video, you can
skim evenly spaced highlights right in the grid.

[Get started](#get-started) · [How to use everything](docs/USAGE.md) · [Update an existing install](docs/STARTER.md#update-an-existing-installation) · [Troubleshooting](docs/USAGE.md#something-feels-off)

## The short version

- **Browse first.** A dense grid, live previews, adjustable tile sizes, and
  quick playback controls keep the media front and center.
- **Bring your folders.** Choose the directories you want to see in setup.
  Switch between them from the folder name at the top left.
- **Pick up where you left off.** Refresh your tab and return to the same
  folder, gallery position, or open media item. Video playback positions stay
  with the server catalog.
- **Give your storage a break.** Generated previews and recently viewed
  source ranges live on the host cache. Optional browser memory keeps clips
  nearby as you scroll back.
- **Make a large library manageable.** See scan progress, pause indexing,
  explore a folder storage map, and review failed files in a dedicated repair
  page.
- **Use the machines you have.** Run independent libraries on a NAS, desktop,
  or laptop and add them to a Server's Node switcher. Each machine owns its
  media, catalog, and sign-in.

Your original media lives on storage you choose. You download VidStream and
host it yourself. The browser connects to your installation.

## Get started

Have a media folder and a machine that can run Docker. The starter supports
macOS, Linux, and Windows using Linux containers. An SSD for the catalog and
cache makes a difference, especially when your originals live on an HDD,
DAS, or NAS.

For a new checkout on macOS or Linux, open a terminal and run these in order.

```sh
git clone https://github.com/5u8han/VidStream.git
cd VidStream
bash ./Start-Here.sh
```

1. `git clone` downloads the app into a new `VidStream` folder.
2. `cd VidStream` moves the terminal into that folder.
3. `bash ./Start-Here.sh` opens the setup menu. Choose **First-time setup**.
   It checks Docker, asks for folders, memory, network access, and a theme,
   then saves your configuration and starts VidStream. New guided installs use
   writable media mounts for confirmed deletion and disk favorite tags.

On Windows, download or clone the repo and double-click
[Start-Here.bat](Start-Here.bat). On a server without a desktop, the starter
lets you type folder paths with Tab completion.

Open the address the starter prints. Use its one-time owner setup code,
choose a passphrase, then select **Enter Library**. A good first check is to
open the folder name at the top left, pick another folder, and play one of
its videos. You can browse and open items while video previews encode in the background. Choose LAN
access and port 80 if you want an address
like `http://subuntu.local/` from another device. That hostname needs to
resolve on your network.

On a new installation, the starter keeps its private `compose.yaml` and
`vidstream-local/` in the checkout. Keep both when updating.
[Step-by-step setup](docs/STARTER.md)

## Find your way around

The home address opens a quiet **Enter Library** screen. Click it or press
**Enter** when you want to see media. Want to jump straight to a folder?
Choose **Options → Gallery → Layout → Start page**. Each browser can pick
a folder or **All media**. A direct link still opens its destination.

Middle-click a photo or video to enlarge it. Middle-click again to shrink it.
VidStream remembers individual sizes and Favorites on the host.
Choose **Recommended** in the gallery sort menu to bring frequently watched
items and related folders forward. [How viewing history works](docs/USAGE.md#recommendations-and-viewing-history)

| Control | What you get |
| --- | --- |
| **Library** | Switch folders, open scan controls, or manage media mounts |
| **Photos**, **Videos**, and **Favorites** | Filter the gallery right from the toolbar |
| **Node**, top center | Other saved VidStream machines |
| **Options** | Gallery layout, filters, subfolder browsing, live previews, and player preferences |
| **Settings** | Customize and export your glass appearance, schedule scans, manage backups, and install updates |
| **Operations** | Scan activity, quick inventory, repairs, resources, storage maps, benchmark, logs, and account activity |
| Any media tile | The full viewer, metadata, playback controls, and saved flags |

For a long video, use **Optimized** previews to skim its timeline. VidStream
stitches five-second samples into one cached video, targeting one sample
per 30 seconds of source time and spacing up to 36 samples across the video
by default. Clips of 30 seconds or less play in full. Clips from 30 to 60
seconds preview their first 30 seconds. An uncached highlight can take
time to encode. The preview queue runs separately from indexing and rotates
across folders, so a large first folder cannot monopolize the queue.

The grid plays up to eight muted previews on computers and four on phones
and tablets by default. Change **Simultaneous previews** under **Options →
Playback → Video previews** for each browser.

Want to keep more ready clips? **Options → Playback → Video previews → Browser preview
memory** offers up to 2 GiB per tab. New browsers start at 1 GiB. You can set
it to Off on any device. [Gallery and player guide](docs/USAGE.md)

Wondering whether the scanner missed a folder? Open **Dashboard → Quick inventory**,
select a library, and click **Count files**. VidStream reads the directory names
and compares supported files with the catalog. You can download the relative
paths of missing items or unreadable directories to investigate. [Inventory guide](docs/USAGE.md#check-what-the-scanner-missed)

## Keep your progress through updates

In a guided Git installation, open **Settings → Updates → Check for updates**.
Choose **Install update** if one is available. On the host, **Start-Here →
Update VidStream** does the check and applies an available update in one step.
Both compare the running build with GitHub's `main` commit. When you're
current, you can keep watching without a rebuild or restart.

Moving up from an older version? Start with the [one-time upgrade
steps](docs/STARTER.md#update-an-existing-installation). In-app installation
uses a small helper that Start-Here runs on the Docker host. After a host
reboot, choose **Start existing VidStream** to reconnect it.

The catalog, account, disk cache, and playback positions live in persistent
storage. Keep the same Compose project and mounts when upgrading. By default
VidStream reopens known libraries from the catalog and automatically indexes
newly added libraries. Configure optional rescans in **Settings → Library work
→ Indexing schedule**. [Updates](docs/STARTER.md#update-an-existing-installation) · [Persistent storage](docs/PORTABLE_CACHE.md)

## A few things to know

- **The first import does real work.** Indexing reads files for metadata and
  posters. A separate queue builds optimized video previews and prioritizes
  videos you have on screen. Dashboard shows what's running and lets you pause indexing.
- **Preview speed has several moving parts.** Storage, server encoding,
  network delivery, and browser decoding all matter. Run the built-in
  benchmark from the device you normally watch on.
- **You control media writes.** In **Folders → Manage folders**, turn off
  **Allow deletion and disk favorite tags** to browse with read-only media mounts.
  Saving a crop or trim requires a writable mount and keeps an archived original.
- **Repairs have limits.** A failed import can be retried and a compatible
  playback copy can be rebuilt. Missing source data needs recovery from an
  original, a backup, or a specialist tool.
- **Your installation has its own sign-in.** Each connected machine checks
  its own owner session. Keep the private configuration and catalog backed up.

[Performance guide](docs/PERFORMANCE.md) · [Repair and recovery](docs/MEDIA_AUDIT.md) · [Security and privacy](SECURITY.md)

## What runs underneath

| Layer | Tools |
| --- | --- |
| Server and catalog | Node.js, embedded SQLite, no runtime npm dependencies |
| Browser | HTML, CSS, JavaScript, native video playback, HTTP range requests |
| Media preparation | FFmpeg, FFprobe, ImageMagick, libheif, ExifTool |
| Optional search tags | Python, OpenCV, Tesseract, and the optional object-recognition stack |
| Deployment | Docker Compose with Linux amd64/arm64 support, or native Node.js |

Prepare upscaled or interpolated media in your own tools, then add the
finished files to a selected folder. VidStream handles gallery previews and
compatible playback copies.

## The guide shelf

| You want to… | Start here |
| --- | --- |
| Set up your first library or manage the launcher | [Start-Here](docs/STARTER.md) |
| Use each gallery, playback, and Dashboard feature | [User guide](docs/USAGE.md) |
| Find requirements, manual installs, and explained commands | [Command reference](docs/COMMANDS.md) |
| Choose folder mounts | [Mounted folders](docs/MOUNTED_FOLDERS.md) |
| Connect more machines | [Nodes](docs/NODES.md) |
| Tune a huge library | [Performance](docs/PERFORMANCE.md) |
| Compare servers and viewing devices | [Benchmark](docs/BENCHMARK.md) |
| Move your catalog and cache | [Portable storage](docs/PORTABLE_CACHE.md) |
| Try a server RAM cache | [RAM cache](docs/RAM_CACHE.md) |
| Enable hardware encoding or recognition | [Hardware](docs/HARDWARE.md) |
| Review media failures or export originals for recovery | [Media audit and repair](docs/MEDIA_AUDIT.md) |
| Check publishing or deployment details | [Docker Hub](docs/DOCKER_HUB.md) · [Security](SECURITY.md) |
| See what changed | [Changelog](CHANGELOG.md) |

VidStream began as a video-first successor to
[photo-stream](https://github.com/waschinski/photo-stream).
Available under the [MIT License](LICENSE).
