# VidStream Start-Here

Get a VidStream checkout and open that folder. The starter configures a single
self-hosted instance. Docker reads your selected folders on your machine.

On macOS or Linux, open the launcher from the checkout.

```sh
bash ./Start-Here.sh
```

This opens the action menu. **First-time setup** checks Docker and starts the
local engine if needed. If Docker is missing on a supported system, it asks
before launching an administrator-approved install. It creates a local Compose
file and the private `vidstream-local/` directories for the starter project,
then starts VidStream with writable media mounts. To switch to read-only access,
turn off **Allow deletion and disk favorite tags** in **Folders → Manage folders**
and choose **Update Docker to load folders**.

Automatic Linux installation uses Docker's signed packages on Debian or Ubuntu
with systemd on x86-64 or ARM64. Other Linux distributions can run the helper
with an existing local Docker Engine and the Compose plugin. Use `--terminal`
with the Bash helper to enter folder paths. Use `--plain` for the numbered
menu without the terminal screen. [Docker Engine installation](https://docs.docker.com/engine/install/)

On Windows, double-click `Start-Here.bat` in the checkout. It opens the same
menu in PowerShell and keeps the terminal open for the result. Docker Desktop
may ask you to accept its terms or finish installing WSL before first-time
setup can continue. Use a checkout in your own user directory so the host storage inherits private permissions. [Docker Desktop for Windows](https://docs.docker.com/desktop/setup/install/windows-install/)

1. Choose **First-time setup**. Pick **Server** to host multiple libraries
   and manage connections to other instances, or **Library node** to serve
   a library to a server. You can change the role under **Node → Connection settings**
   in VidStream.
2. Enter a RAM ceiling and optional extra swap in GiB, then choose local-only
   or LAN access. See the options below.
3. On a server, use the media checklist. Press **A** to pick a folder or **I**
   to import a text file with one absolute path per line. Use **Space** to
   include or exclude a folder, **P** to make it the first library, and
   **Enter** to review. A library node needs just one folder. If the graphical
   picker cannot open, enter a path in the terminal. Bash supports **Tab**
   completion.
4. Choose **White**, **Dark** or **System**. Press Enter for White. A theme you
   select later in VidStream takes precedence over this starting preference.
5. Open the address the helper displays, normally `http://127.0.0.1/`.
   Enter the owner setup code shown by the helper and choose a passphrase
   in the browser.

The helper saves a private `compose.yaml` beside Start-Here in the checkout.
Each machine generates its own file. Git and the Docker build context ignore
it because it contains local folder paths. From that checkout, Docker Compose
prefers `compose.yaml` and uses its `vidstream-starter` project name by default.
If you set `COMPOSE_FILE` or `COMPOSE_PROJECT_NAME` in the shell or `.env`, use
the explicit project and file in the command printed by Start-Here.

Start-Here still finds an earlier `VidStream-setup/compose.yaml` in your home
directory when the checkout has no `compose.yaml`. To manage that installation
from the checkout, copy the old file beside Start-Here as `compose.yaml` and
keep its `name: vidstream-starter`. Use the checkout copy for future edits.
The project name keeps it connected to the same Docker volumes. Keep custom
relative paths valid when moving the file. `VIDSTREAM_INSTALL_DIR` explicitly
selects a different directory.

New guided installs keep the account, catalog and cache in `vidstream-local/`
beside the Compose file. Existing installs can move from Docker volumes using
Start-Here. [Portable storage and migration](PORTABLE_CACHE.md) [Docker bind mount reference](https://docs.docker.com/engine/storage/bind-mounts/)

## Change the folders on a server

Choose **Manage media folders** from Start-Here. The current mounts start
checked. Review additions, uncheck folders to unmount them, and put the library
you want listed first at the top. Choose the opening view in **Options → Gallery → Layout → Start page**. The helper saves the reviewed list in
`compose.yaml`. Apply it immediately or choose **Start VidStream** later.
Removing a mount leaves the files on the original drive.

## Manage a running installation from the browser

Choose **Folders → Manage folders** in the running app. **Browse host** lists the computer’s media locations and mounted media drives even when you connect from another machine. A host with a desktop also offers **Choose on host desktop…**. **Import folder list** accepts a CSV export or one absolute host path per line in a text file. Review the list, then choose **Update Docker to load folders** to save it and restart this instance. **Settings → Host** controls memory, network access, power, and migration. [Host controls and migration](USAGE.md#manage-the-docker-host)

Web controls use a host companion that needs Python and permission to use the local Docker engine. Choose **Start existing VidStream** on the host to connect it after upgrading. You can continue using the launcher directly on machines where the companion is unavailable.

## Choose memory and network access

For an existing guided installation, choose **Configure memory and access**.
The launcher starts from the saved values and changes only the RAM limit,
RAM-plus-swap limit, port binding and advertised address. You can apply the
settings immediately or save them until your next start. Applying the
changes briefly recreates the service using the existing media mounts,
catalog and cache. For custom port mappings or an existing reverse proxy,
edit the Compose configuration directly.

- **Maximum RAM in GiB** is a ceiling. It defaults to 2 GiB for new installs.
  Leave room for the host and any other services. **Extra swap** defaults to
  zero. Docker can use the amount you give it only if the host has swap
  available. [Docker memory and swap limits](https://docs.docker.com/engine/containers/resource_constraints/#--memory-swap-details)
- **This machine only** publishes to loopback. **Other devices on the LAN**
  can listen on a specific IPv4 address or all IPv4 interfaces. Enter the
  hostname or IP your viewers can reach. The launcher records that name
  without registering it in DNS. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/)
- **Published port** defaults to 80, so the HTTP address needs no port
  suffix. Use 8080 or 4000 if 80 is occupied. Choosing 443 still serves
  HTTP. For HTTPS on port 443, configure a certificate with the
  [local HTTPS overlay](NODES.md#optional-https-on-port-443).

From the checkout with the generated `compose.yaml`, you can check the
configuration, read the setup code or start again after fixing a path or port.

```sh
docker compose config --quiet
docker compose logs stream
docker compose up -d --pull never --wait stream
```

- `config --quiet` validates the selected Compose file without starting Docker
  services or changing files.
- `logs stream` reads the service logs, including the private owner setup code
  on a new installation. It does not change files or Docker data.
- `up -d --pull never --wait stream` starts or recreates the service with the
  local image and waits for it to be healthy. It reuses the configured data, cache and
  archive storage and uses the saved media access settings.

For a normal teardown, `docker compose down` stops and removes the container
and its network while retaining the image and volumes. For a disposable test
installation, `docker compose down --rmi all -v` also removes the service
image and deletes the account, catalog, history, cache and any archived
originals in the project's non-external named volumes. Host bind-mounted
files, including `vidstream-local/` on a portable setup, stay on disk. Rebuild
or pull the image before starting again.

## Stop, start, or prepare storage to move

**From your browser.** On a guided installation, sign in as the owner and open **Settings → Host → Run or move this instance**.

| What you want to do | Where to go |
| --- | --- |
| Turn the gallery off and start it later | Select **Stop instance**. VidStream takes you to the host's power page, where you can watch the shutdown finish. Bookmark the page. Choose **Start gallery** when you want the same saved installation back, then **Open gallery**. |
| Take a short break | Enter the number of minutes under **Start again after**, then choose **Stop instance**. Zero leaves the gallery stopped until you start it. The host and its helper must stay running for the timer. |
| Use a different browser after shutdown | While signed in, select **Open power page → Show recovery code** and save that code privately. Visit the same power-page address from the other browser and unlock it with the code. The code grants the ability to check and start this instance. Media access still uses gallery sign-in. |
| Prepare the installation for another machine | Select **Prepare to move…** and wait for the matching action to say **Ready to copy** with the gallery stopped. Keep it stopped throughout the copy. Follow the [migration steps](PORTABLE_CACHE.md#move-to-another-host) to move the files and remap your media on the destination. |
| Download a catalog backup while the gallery stays online | Open **Settings → Library work → Storage and backups → Create catalog backup** and download the snapshot. A complete migration also needs the portable storage and saved Compose file. |

The power page runs in the helper on the Docker host. For a gallery at `http://subuntu/`, its default address is `http://subuntu:47831/vidstream-host/`. Opening it from Settings checks the connection before stopping the gallery. Its listener follows the installation's host binding and starts when you first pair a browser. With a loopback-only installation, forward that port in your SSH tunnel as well as the gallery port. For HTTPS, configure an independent reverse proxy to send the same hostname's `/vidstream-host/` path to the helper, preserving the path, `Host`, and `X-Forwarded-Proto: https`. That proxy needs to remain running during the gallery shutdown. The page stays on HTTPS in the browser.

Pairing lasts 30 days in that browser. If the host itself restarts, choose **Start existing VidStream** in Start-Here to reconnect the host helper. Each machine has its own power address and recovery code.

**Start existing VidStream** reuses the saved Compose project and its local
image. **Stop VidStream** gives the service up to five minutes to finish an
orderly shutdown. **Prepare storage to move** stops the service and prints
the folder and private Compose file to copy. For a standard older guided
installation, the same option first copies its three named volumes to
`vidstream-local/`. It retains the old volumes and saves the old Compose
file for rollback. [Portable storage and migration](PORTABLE_CACHE.md)

<a id="test-an-update-on-your-existing-installation"></a>

## Update an existing installation

Update the host that owns the library you want to change. Both options below
work with an official Git checkout on `main` and a guided installation that
uses the local image `vidstream-starter:local`. Each node updates separately.

**Coming from a version with no Updates option?** Go to the original Git
checkout used for that installation. If you have local source edits, save
them before you update. On its clean `main` branch, run this once.

```sh
git pull --ff-only origin main
```

This downloads the new launcher and source and advances the checkout when Git
can do so without a merge. Your running service still uses its existing image.
Open the updated launcher and choose **Update VidStream** to build and start
the release with your saved folders. Keep the generated `compose.yaml` and
persistent storage. An older image without a recorded commit needs one build
to establish its revision.

| Where you are | What to do |
| --- | --- |
| Watching in the browser | Sign in as the owner, open **Settings → Updates**, and choose **Check for updates**. If an update is available, choose **Install update**. When the service returns, reload the gallery. |
| On the host or connected over SSH | Open Start-Here and choose **Update VidStream**. The launcher checks for a newer commit and applies it if needed. |
| On a manual, registry-image, native, or source ZIP installation | Use the [update procedure for your deployment](COMMANDS.md#update-and-verify-the-existing-installation). |

Both guided paths compare the **running image revision** with the official
GitHub `main` commit. Two builds can have the same version number and different
commits. If the latest build is already running, checking finishes without
a rebuild or restart. When an update is available, the launcher builds the
image before replacing the running container. A build failure leaves the
current container serving your gallery. If the new container fails its
startup check, read the service logs on the host. The saved Compose file,
media mounts, catalog, and cache remain available.

**How the browser reaches Docker.** Start-Here starts a background helper
under your host account. The web app puts a check or install request in
`.vidstream-updater/`, a private directory next to the generated Compose
file. The helper checks the official repository and applies the update on
that host. The browser can close after submission. The helper requires
Python 3.8 or newer, Git access to the repository, and permission to use
Docker under the host account. On a Linux machine that needs an interactive
sudo prompt for Docker, use the launcher update.

If Settings reports a disconnected helper after a host reboot, open
Start-Here on that host and choose **Start existing VidStream**. The account,
folders, and cache come from the saved installation. Without a helper,
Settings can still check GitHub when reachable. It needs a known build
revision to tell you whether you're current.

After upgrading, open the folder you usually browse, play a video, and check
**Settings → Updates** for its revision. By default a completed catalog with
matching media roots reopens from disk. **Settings → Library work → Indexing schedule**
controls whether this host also scans on startup. [Scan behavior](PERFORMANCE.md)

## Add a folder to an existing setup

With your VidStream server running, open Start-Here and choose **Add a
media folder**. The launcher checks the current role before opening the
folder picker. Change the instance to **Server** in VidStream to enable
adding a folder. This option edits the `compose.yaml` created by Start-Here and
uses the VidStream image already on your machine. Select one folder. The
launcher validates the edit and saves a mount using the library's access mode. The original
primary folder still opens after sign-in. When you are ready to apply the
new mount, run the command printed by the launcher. It recreates only the
VidStream service with the added mount. Playback briefly stops during
recreation. Compose reuses the local image and storage. The folder appears in
the dropdown when the service starts. You can also add or import a list in
**Folders → Manage folders** and apply it from the browser.

## Headless Linux over SSH

1. Connect to the Linux server over SSH. Mount the NAS share on Linux first.
   Its Ethernet link-local IP can carry the NAS connection. VidStream takes
   the mount directory, such as `/mnt/nas/Photos`, as its source. Use a path
   you can open on the server. A block device such as `/dev/sda3` must be
   mounted before its files can be selected. A NAS-only Ethernet link
   supplies access to the share. The first pull or source build also needs
   internet access unless the required images and packages are already local.
2. Run `bash ./Start-Here.sh` in the checkout to open the setup menu. Use an
   interactive SSH session so Bash can offer completion. Choose
   **First-time setup** or **Manage media folders**, then add a path. Start typing your path,
   press **Tab** to complete it, and press **Enter** to select it. Press Tab
   twice to list matching entries when the prefix is ambiguous. Enter the
   path as you would see it on disk, including any spaces. The `--terminal`
   option forces this mode even in a desktop session.
3. With LAN access, open the chosen address from your Mac or other computer.
   With local-only access, open a second terminal on the
   computer where you want to browse. Replace `user@ubuntu-host` with the SSH
   address you normally use and run the following.

   ```sh
   ssh -N -L 127.0.0.1:8080:127.0.0.1:80 user@ubuntu-host
   ```

   This forwards port 8080 on the browsing computer to port 80 on the
   Ubuntu server over SSH. Keep the terminal open and visit
   `http://127.0.0.1:8080` in your browser. Ctrl+C closes the tunnel. Set the
   second port to the server's published port if you picked another port.

On a fresh checkout, plain `docker compose up -d` displays setup guidance
when the manual `URL` setting is missing. Start-Here collects the folders
before launching Docker. In detached mode, Compose starts containers in the
background. It has no interactive folder prompt. For an intentional manual
deployment, configure the address and mounts in the
[manual setup guide](COMMANDS.md#get-the-source-and-start).

## Where the image comes from

With the project Dockerfile present, Start-Here builds `vidstream-starter:local`
from the checkout by default. A fresh clone can use its checked-out code even
when a matching Docker Hub image hasn't been published yet. The initial build
still needs access to its base image and system packages.

Set `VIDSTREAM_IMAGE` to a published image reference before first-time setup
if you want the launcher to pull that image. Without a source Dockerfile,
the default registry reference is `docker.io/5u8han/vidstream:latest`.
The pull must succeed for registry setup to continue. The generated
`compose.yaml` records which image the installation uses.

See [Docker Hub publishing](DOCKER_HUB.md) for GitHub credentials, platform
checks, and verifying the registry image. For a setup that already uses a
published image, follow the registry-image update steps in the
[command reference](COMMANDS.md).
