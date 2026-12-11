#Requires -Version 5.1
param([switch]$UpdateOnly, [switch]$StopOnly, [switch]$PrepareMove, [switch]$Terminal)

$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion.Major -ge 7) { $PSNativeCommandUseErrorActionPreference = $false }

$dockerHelp = 'https://docs.docker.com/desktop/setup/install/windows-install/'
$defaultImage = 'docker.io/5u8han/vidstream:latest'
$utf8 = [System.Text.UTF8Encoding]::new($false)

function Find-DockerDesktop {
    $locations = @()
    if ($env:ProgramFiles) { $locations += (Join-Path $env:ProgramFiles 'Docker\Docker') }
    if ($env:LOCALAPPDATA) { $locations += (Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop') }
    foreach ($location in $locations) {
        $desktop = Join-Path $location 'Docker Desktop.exe'
        if (Test-Path -LiteralPath $desktop -PathType Leaf) { return $desktop }
    }
}

function Find-DockerCli {
    $command = Get-Command docker.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { return $command.Source }
    $desktop = Find-DockerDesktop
    if ($desktop) {
        $cli = Join-Path (Split-Path -Parent $desktop) 'resources\bin\docker.exe'
        if (Test-Path -LiteralPath $cli -PathType Leaf) { return $cli }
    }
}

function Install-DockerDesktop {
    if ((Read-Host 'Docker Desktop is required. Download and install it with administrator approval? [y/N]') -notmatch '^(y|yes)$') {
        throw 'Setup stopped before installing Docker Desktop.'
    }
    $architecture = $env:PROCESSOR_ARCHITEW6432
    if (-not $architecture) { $architecture = $env:PROCESSOR_ARCHITECTURE }
    $architecture = $architecture.ToLowerInvariant()
    if ($architecture -notin @('amd64', 'arm64')) { throw 'Docker Desktop requires 64-bit Windows.' }

    $downloadDirectory = Join-Path ([IO.Path]::GetTempPath()) ('vidstream-docker-' + [Guid]::NewGuid().ToString('N'))
    [IO.Directory]::CreateDirectory($downloadDirectory) | Out-Null
    $installer = Join-Path $downloadDirectory 'Docker Desktop Installer.exe'
    try {
        Write-Host 'Downloading Docker Desktop from Docker...'
        $previousProgress = $ProgressPreference
        try {
            $ProgressPreference = 'SilentlyContinue'
            Invoke-WebRequest -UseBasicParsing -Uri "https://desktop.docker.com/win/main/$architecture/Docker%20Desktop%20Installer.exe" -OutFile $installer -TimeoutSec 900
        } finally { $ProgressPreference = $previousProgress }
        $signature = Get-AuthenticodeSignature -LiteralPath $installer
        if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(?i)\bDocker[\s,]+Inc\b') {
            throw 'The Docker Desktop installer did not have a valid Docker publisher signature.'
        }
        Write-Host 'Approve the Windows administrator prompt for the Docker Desktop installer.'
        $result = Start-Process -FilePath $installer -ArgumentList @('install', '--backend=wsl-2') -Verb RunAs -Wait -PassThru
        if ($result.ExitCode -in @(1641, 3010)) { throw 'Restart Windows to finish Docker Desktop installation, then open Start-Here.bat again.' }
        if ($result.ExitCode -ne 0) { throw "Docker Desktop installation exited with code $($result.ExitCode). See $dockerHelp" }
    } finally {
        Remove-Item -LiteralPath $downloadDirectory -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Assert-LocalDockerContext {
    $endpoint = $env:DOCKER_HOST
    if ($env:DOCKER_CONTEXT -or -not $endpoint) {
        $context = & $script:docker context show
        if ($LASTEXITCODE -ne 0 -or -not $context) { throw 'Could not determine the current Docker context.' }
        $endpoint = & $script:docker context inspect --format '{{.Endpoints.docker.Host}}' $context
        if ($LASTEXITCODE -ne 0) { throw 'Could not inspect the current Docker context.' }
    }
    $script:selectedDockerEndpoint = [string]$endpoint
    if ([string]$endpoint -notmatch '^npipe:/+\./pipe/[^/\\]+$') {
        throw 'Select a local Docker Desktop context before using folders on this computer.'
    }
}

function Get-DockerServerOS {
    $info = [Diagnostics.ProcessStartInfo]::new($script:docker, 'version --format "{{.Server.Os}}"')
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $process = [Diagnostics.Process]::Start($info)
    try {
        $output = $process.StandardOutput.ReadToEndAsync()
        $errors = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit(4000)) {
            if (-not $process.HasExited) { $process.Kill() }
            return
        }
        if ($process.ExitCode -eq 0) { return $output.Result.Trim() }
    } finally { $process.Dispose() }
}

function Start-LocalDocker([switch]$RequireRunning) {
    $serverOS = Get-DockerServerOS
    if (-not $serverOS) {
        if ($RequireRunning) { throw 'Start Docker Desktop, then reopen Start-Here.bat and choose Manage media folders.' }
        $desktop = Find-DockerDesktop
        if (-not $desktop) { throw "Start Docker Desktop and reopen Start-Here.bat. See $dockerHelp" }
        Write-Host 'Starting Docker Desktop. Complete any first-launch prompts in its window.'
        Start-Process -FilePath $desktop
        $deadline = [DateTime]::UtcNow.AddSeconds(120)
        do {
            Start-Sleep -Seconds 3
            Assert-LocalDockerContext
            $serverOS = Get-DockerServerOS
        } until ($serverOS -or [DateTime]::UtcNow -ge $deadline)
        if (-not $serverOS) {
            throw "Docker is still starting. Finish any Docker Desktop or WSL setup, restart Windows if requested, and reopen Start-Here.bat. See $dockerHelp"
        }
    }
    if ($serverOS -ne 'linux') { throw 'Switch Docker Desktop to Linux containers, then reopen Start-Here.bat.' }
    & $script:docker compose version | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose is unavailable. Update Docker Desktop and reopen Start-Here.bat. See $dockerHelp" }
}

function Select-MediaFolder([string]$prompt) {
    if ($script:useFolderPicker) {
        try {
            $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
            try {
                $dialog.Description = $prompt
                $dialog.ShowNewFolderButton = $false
                if ($dialog.PSObject.Properties['UseDescriptionForTitle']) { $dialog.UseDescriptionForTitle = $true }
                if ($dialog.ShowDialog() -eq 'OK') { return $dialog.SelectedPath }
                return
            } finally { $dialog.Dispose() }
        } catch {
            $script:useFolderPicker = $false
            Write-Host 'Folder picker unavailable. Enter folder paths instead.'
        }
    }
    return Read-Host $prompt
}

function Test-AbsoluteWindowsPath([string]$value) {
    return $value -match '^(?:[A-Za-z]:[/\\]|[/\\]{2}[^/\\]+[/\\][^/\\]+)'
}

function Resolve-MediaFolder([string]$inputPath) {
    $inputPath = $inputPath.Trim('"')
    if ($inputPath -match '[\x00-\x1f\x7f]' -or -not (Test-AbsoluteWindowsPath $inputPath) -or
        -not (Test-Path -LiteralPath $inputPath -PathType Container)) {
        throw 'Choose an existing absolute folder path.'
    }
    $resolved = (Get-Item -LiteralPath $inputPath).FullName
    if ($resolved -match '^[A-Za-z]:[/\\]$') { throw 'Choose a media folder inside the drive.' }
    return $resolved.TrimEnd([char[]]'\/')
}

function Get-ExistingFolder([string]$prompt) {
    while ($true) {
        $inputPath = Select-MediaFolder $prompt
        if ([string]::IsNullOrWhiteSpace($inputPath)) { return }
        try { return (Resolve-MediaFolder $inputPath) }
        catch { Write-Host $_.Exception.Message }
    }
}

function Initialize-FolderPicker {
    $script:useFolderPicker = $false
    if (-not $Terminal -and [Environment]::UserInteractive -and [Threading.Thread]::CurrentThread.GetApartmentState() -eq 'STA') {
        try { Add-Type -AssemblyName System.Windows.Forms; $script:useFolderPicker = $true } catch {}
    }
}

function Test-StarterConsole {
    try {
        return $Host.Name -eq 'ConsoleHost' -and -not [Console]::IsInputRedirected -and
            -not [Console]::IsOutputRedirected -and [Console]::WindowWidth -ge 48 -and [Console]::WindowHeight -ge 18
    } catch { return $false }
}

function Read-StarterAction([bool]$configured) {
    $items = @(
        @{ Key = '1'; Label = 'First-time setup'; Detail = 'Choose libraries and start VidStream' },
        @{ Key = '2'; Label = 'Manage media folders'; Detail = 'Add, remove or reorder libraries' },
        @{ Key = '3'; Label = 'Start existing VidStream'; Detail = 'Reuse the saved installation' },
        @{ Key = '4'; Label = 'Stop VidStream'; Detail = 'Keep media, catalog and cache' },
        @{ Key = '5'; Label = 'Prepare storage to move'; Detail = 'Make the installation portable' },
        @{ Key = '6'; Label = 'Configure memory and access'; Detail = 'Adjust RAM, network and port' },
        @{ Key = '7'; Label = 'Update VidStream'; Detail = 'Check for and install updates' },
        @{ Key = '8'; Label = 'Allow a directory in the web folder picker'; Detail = 'Approve a host browsing location' },
        @{ Key = 'q'; Label = 'Exit'; Detail = 'Close Start-Here' }
    )
    $visual = Test-StarterConsole
    $selected = if ($configured) { 2 } else { 0 }
    while ($true) {
        if ($visual) { Clear-Host }
        Write-Host 'VidStream  /  Start Here' -ForegroundColor Cyan
        Write-Host ''
        for ($i = 0; $i -lt $items.Count; $i++) {
            $item = $items[$i]
            $prefix = if ($visual -and $i -eq $selected) { ' > ' } else { '   ' }
            $line = $prefix + $item.Key.ToUpperInvariant() + '  ' + $item.Label
            if ($visual -and [Console]::WindowWidth -ge 79) { $line = $line.PadRight(52) + $item.Detail }
            if ($visual -and $i -eq $selected) { Write-Host $line -ForegroundColor Cyan }
            else { Write-Host $line }
        }
        if (-not $visual) {
            $choice = Read-Host 'Choose an action [1-8/Q]'
            if ($null -eq $choice) { return 'q' }
            if ($choice -match '^[1-8q]$') { return $choice.ToLowerInvariant() }
            continue
        }
        Write-Host ''
        Write-Host 'Up/Down move    Enter select    1-8 shortcut    Esc exit' -ForegroundColor DarkGray
        $key = [Console]::ReadKey($true)
        switch ($key.Key) {
            UpArrow { $selected = ($selected + $items.Count - 1) % $items.Count }
            DownArrow { $selected = ($selected + 1) % $items.Count }
            Enter { Clear-Host; return $items[$selected].Key }
            Escape { return 'q' }
            default {
                $choice = [string]$key.KeyChar
                if ($choice -match '^[1-8q]$') { Clear-Host; return $choice.ToLowerInvariant() }
            }
        }
    }
}

function Read-MediaFolderList {
    if ($script:useFolderPicker) {
        try {
            $dialog = New-Object System.Windows.Forms.OpenFileDialog
            try {
                $dialog.Title = 'Open a text list of media folders'
                $dialog.Filter = 'Path lists (*.txt)|*.txt'
                if ($dialog.ShowDialog() -ne 'OK') { return }
                $file = $dialog.FileName
            } finally { $dialog.Dispose() }
        } catch { $file = Read-Host 'Text file with one folder path per line' }
    } else { $file = Read-Host 'Text file with one folder path per line' }
    if (-not $file) { return }
    $item = Get-Item -LiteralPath $file.Trim('"')
    if ($item.PSIsContainer -or $item.Length -gt 65536) { throw 'Choose a text file no larger than 64 KB.' }
    $lines = [IO.File]::ReadAllLines($item.FullName)
    if ($lines.Count -gt 256) { throw 'Use no more than 256 lines per list.' }
    $verified = foreach ($line in $lines) {
        if (-not [string]::IsNullOrWhiteSpace($line)) { Resolve-MediaFolder $line }
    }
    if (-not $verified) { throw 'The text list has no folders.' }
    return $verified
}

function Read-StarterFolders([string[]]$initial = @()) {
    $rows = [Collections.Generic.List[object]]::new()
    foreach ($folder in $initial) { $rows.Add([pscustomobject]@{ Path = $folder; Included = $true }) }
    $visual = Test-StarterConsole
    $selected = 0
    $notice = ''
    while ($true) {
        if ($visual) { Clear-Host }
        Write-Host 'VidStream  /  Media folders' -ForegroundColor Cyan
        Write-Host ''
        if ($rows.Count -eq 0) { Write-Host 'No folders selected.' }
        $included = @($rows | Where-Object Included)
        $primary = if ($included.Count) { $included[0].Path } else { $null }
        $first = 0
        $end = $rows.Count
        if ($visual) {
            $visible = [Math]::Max(1, [Math]::Min(12, [Console]::WindowHeight - 10))
            $first = [Math]::Max(0, $selected - $visible + 1)
            $end = [Math]::Min($first + $visible, $rows.Count)
        }
        for ($i = $first; $i -lt $end; $i++) {
            $row = $rows[$i]
            $prefix = if ($visual -and $i -eq $selected) { '> ' } else { '  ' }
            $mark = if ($row.Included) { '[x]' } else { '[ ]' }
            $note = if ($row.Path -eq $primary) { ' (opens first)' } else { '' }
            $path = $row.Path
            if ($visual) {
                $available = [Math]::Max(15, [Console]::WindowWidth - $note.Length - 17)
                if ($path.Length -gt $available) { $path = '...' + $path.Substring($path.Length - $available + 3) }
            }
            $line = $prefix + $mark + ' ' + ($i + 1) + '. ' + $path + $note
            if ($visual -and $i -eq $selected) { Write-Host $line -ForegroundColor Cyan }
            else { Write-Host $line }
        }
        if ($notice) { Write-Host $notice -ForegroundColor Yellow; $notice = '' }
        Write-Host ''
        if ($visual) {
            Write-Host "$($included.Count) selected of $($rows.Count)    Up/Down move    Space check/uncheck"
            Write-Host 'A add    I import text list    P make first    Enter review    Esc cancel'
            $key = [Console]::ReadKey($true)
            switch ($key.Key) {
                UpArrow { $selected = [Math]::Max(0, $selected - 1); continue }
                DownArrow { $selected = [Math]::Max(0, [Math]::Min($rows.Count - 1, $selected + 1)); continue }
                Spacebar { $choice = 'toggle' }
                Enter { $choice = 'review' }
                Escape { return }
                default { $choice = [string]$key.KeyChar }
            }
            if ($key.Key -in @('UpArrow', 'DownArrow')) { continue }
        } else {
            $choice = Read-Host 'Number check/uncheck, P followed by number make first, A add, I import, R review, Q cancel'
            if ($null -eq $choice -or $choice -eq 'q') { return }
            if ($choice -match '^\d{1,3}$' -and [int]$choice -ge 1 -and [int]$choice -le $rows.Count) {
                $selected = [int]$choice - 1
                $choice = 'toggle'
            }
            if ($choice -match '^p\s*(\d{1,3})$' -and [int]$Matches[1] -ge 1 -and [int]$Matches[1] -le $rows.Count) {
                $selected = [int]$Matches[1] - 1
                $choice = 'p'
            }
            if ($choice -eq 'r') { $choice = 'review' }
        }
        switch ($choice) {
            toggle { if ($rows.Count) { $rows[$selected].Included = -not $rows[$selected].Included } }
            p {
                if ($rows.Count -and $rows[$selected].Included) {
                    $row = $rows[$selected]
                    $rows.RemoveAt($selected)
                    $rows.Insert(0, $row)
                    $selected = 0
                } else { $notice = 'Check a folder before making it the first library.' }
            }
            { $_ -in @('a', 'i') } {
                try {
                    $paths = if ($choice -eq 'a') { Get-ExistingFolder 'Choose a media folder' } else { Read-MediaFolderList }
                    $known = @($rows | ForEach-Object { $_.Path })
                    $newPaths = @($paths | Where-Object { $_ -and $_ -notin $known } | Select-Object -Unique)
                    if ($rows.Count + $newPaths.Count -gt 256) { throw 'Choose no more than 256 folders.' }
                    foreach ($folder in $paths) {
                        $existingRow = $rows | Where-Object { $_.Path -eq $folder } | Select-Object -First 1
                        if ($existingRow) { $existingRow.Included = $true }
                        elseif ($folder) { $rows.Add([pscustomobject]@{ Path = $folder; Included = $true }) }
                    }
                    if ($newPaths.Count) { $selected = $rows.Count - $newPaths.Count }
                } catch { $notice = $_.Exception.Message }
            }
            review {
                if (-not $included.Count) { $notice = 'Check at least one folder to continue.'; continue }
                if ($visual) { Clear-Host }
                Write-Host 'Review media folders' -ForegroundColor Cyan
                for ($i = 0; $i -lt $included.Count; $i++) {
                    $suffix = if ($i -eq 0) { ' (opens first)' } else { '' }
                    Write-Host ('  ' + ($i + 1) + '. ' + $included[$i].Path + $suffix)
                }
                if ($initial.Count) { Write-Host 'Unchecked folders are unmounted on restart. Their files stay on disk.' }
                if ((Read-Host 'Use this list? [y/N]') -match '^(y|yes)$') { return $included.Path }
            }
        }
    }
}

function Invoke-StarterCompose([string]$file, [string[]]$dockerArgs) {
    $previousEnvFileSetting = $env:COMPOSE_DISABLE_ENV_FILE
    $previousEnvFiles = $env:COMPOSE_ENV_FILES
    $previousRemoveOrphans = $env:COMPOSE_REMOVE_ORPHANS
    Push-Location -LiteralPath $setupDirectory
    try {
        $env:COMPOSE_DISABLE_ENV_FILE = '1'
        $env:COMPOSE_ENV_FILES = $null
        $env:COMPOSE_REMOVE_ORPHANS = '0'
        & $script:docker compose --project-name vidstream-starter --project-directory $setupDirectory --file $file @dockerArgs
    } finally {
        $env:COMPOSE_DISABLE_ENV_FILE = $previousEnvFileSetting
        $env:COMPOSE_ENV_FILES = $previousEnvFiles
        $env:COMPOSE_REMOVE_ORPHANS = $previousRemoveOrphans
        Pop-Location
    }
}

function Write-ValidatedDraft([string]$yaml) {
    [IO.Directory]::CreateDirectory($setupDirectory) | Out-Null
    $draft = Join-Path $setupDirectory ('.compose-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::WriteAllText($draft, $yaml, $utf8)
        Invoke-StarterCompose $draft @('config', '--quiet') | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'Docker Compose rejected the generated configuration.' }
        return $draft
    } catch {
        Remove-Item -LiteralPath $draft -Force -ErrorAction SilentlyContinue
        throw
    }
}

function Read-SetupInteger([string]$prompt, [int]$default, [int]$min, [int]$max) {
    do {
        $answer = Read-Host "$prompt [$default]"
        if (-not $answer) { return $default }
        $value = 0
        if ($answer -match '^\d{1,5}$' -and [int]::TryParse($answer, [ref]$value) -and $value -ge $min -and $value -le $max) {
            return $value
        }
        Write-Host "Enter a whole number between $min and $max."
    } while ($true)
}

function Get-SetupMemoryDefault {
    $bytes = 0L
    try { $raw = & $script:docker info --format '{{.MemTotal}}' 2>$null }
    catch { return 2 }
    if ($LASTEXITCODE -ne 0 -or -not [long]::TryParse([string]$raw, [ref]$bytes) -or $bytes -lt 1GB) {
        return 2
    }
    $total = [Math]::Floor($bytes / 1GB)
    return [int][Math]::Max(1, $total - [Math]::Max(2, [Math]::Ceiling($total / 4)))
}

function Read-DeploymentSettings([int]$memory, [int]$swap, [string]$bind, [string]$address, [int]$port) {
    $memory = Read-SetupInteger 'Maximum RAM in GiB' $memory 1 99999
    $swap = Read-SetupInteger 'Extra swap in GiB (requires host swap)' $swap 0 99999
    $defaultAccess = if ($bind -eq '127.0.0.1') { 1 } else { 2 }
    $access = Read-SetupInteger 'Access: [1] This machine only, [2] Other devices on the LAN' $defaultAccess 1 2
    $port = Read-SetupInteger 'Published HTTP port (80 for a bare URL, 8080 or 4000 as alternatives; 443 needs separate TLS for HTTPS)' $port 1 65535
    if ($port -eq 443) { Write-Host 'Port 443 will still serve HTTP. Use the HTTPS overlay with a certificate for TLS.' }
    if ($access -eq 1) {
        $bind = '127.0.0.1'
        $address = '127.0.0.1'
    } else {
        if ($bind -eq '127.0.0.1') { $bind = '0.0.0.0' }
        do {
            $inputBind = Read-Host "IPv4 address to listen on (0.0.0.0 for all IPv4 interfaces) [$bind]"
            if (-not $inputBind) { $inputBind = $bind }
            $parsed = $null
            $validBind = $inputBind -match '^(?:0|[1-9][0-9]{0,2})(?:\.(?:0|[1-9][0-9]{0,2})){3}$' -and
                $inputBind -notmatch '^127\.' -and [System.Net.IPAddress]::TryParse($inputBind, [ref]$parsed)
            if (-not $validBind) { Write-Host 'Enter an IPv4 LAN address or 0.0.0.0.' }
        } until ($validBind)
        $bind = $inputBind

        if ($address -in @('127.0.0.1', 'localhost', '0.0.0.0')) { $address = $env:COMPUTERNAME }
        do {
            $inputAddress = Read-Host "Hostname or IPv4 address other devices use to reach this server [$address]"
            if (-not $inputAddress) { $inputAddress = $address }
            $validAddress = $inputAddress -match '^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$' -and
                $inputAddress -notmatch '^127\.' -and $inputAddress -notin @('localhost', '0.0.0.0')
            if (-not $validAddress) { Write-Host 'Enter a LAN hostname or IPv4 address, such as subuntu.local.' }
        } until ($validAddress)
        $address = $inputAddress
    }
    $url = if ($port -eq 80) { "http://$address/" } else { "http://${address}:$port/" }
    return @{ memory = "$memory"; swap = "$swap"; bind = $bind; address = $address; port = "$port"; url = $url }
}

function Build-RevisionImage([string]$image, [string]$revision, [string]$gitPath) {
    $archive = [IO.Path]::GetTempFileName()
    try {
        & $gitPath -C $PSScriptRoot archive --format=tar "--output=$archive" $revision
        if ($LASTEXITCODE -ne 0) { throw 'Could not export the selected commit for Docker.' }
        $arguments = @('build', '--pull', '--build-arg', "VIDSTREAM_REVISION=$revision",
            '--label', "org.opencontainers.image.revision=$revision", '--tag', $image, '-')
        $null = Invoke-StorageDocker $arguments ([IO.File]::ReadAllBytes($archive)) -1
    } finally { Remove-Item -LiteralPath $archive -Force -ErrorAction SilentlyContinue }
}

function Build-CheckoutImage([string]$image) {
    $git = Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($git -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot '.git'))) {
        $changes = @(& $git.Source -C $PSScriptRoot status --porcelain)
        if ($LASTEXITCODE -eq 0 -and -not $changes.Count) {
            $revision = & $git.Source -C $PSScriptRoot rev-parse --verify 'HEAD^{commit}'
            if ($LASTEXITCODE -ne 0) { throw 'Could not identify the source revision.' }
            Build-RevisionImage $image $revision $git.Source
            return
        }
    }
    & $script:docker build --pull --tag $image $PSScriptRoot
    if ($LASTEXITCODE -ne 0) { throw 'The VidStream image build failed.' }
}

function Start-FirstTimeSetup {
    $shippedCompose = Join-Path $PSScriptRoot 'docker-compose.yml'
    foreach ($name in @('compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml')) {
        $existing = Join-Path $setupDirectory $name
        if ($existing -eq $shippedCompose) { continue }
        if (Test-Path -LiteralPath $existing) {
            Write-Host "VidStream is already configured at $existing. Use that Compose file to manage it."
            return
        }
    }

    $port = 80
    if ($env:VIDSTREAM_PORT -and (-not [int]::TryParse($env:VIDSTREAM_PORT, [ref]$port) -or $port -lt 1 -or $port -gt 65535)) {
        throw 'VIDSTREAM_PORT must be a number from 1 to 65535.'
    }
    $script:docker = Find-DockerCli
    if (-not $script:docker) {
        Install-DockerDesktop
        $script:docker = Find-DockerCli
        if (-not $script:docker) { throw "Restart Windows or reopen Start-Here.bat. See $dockerHelp" }
    }
    Assert-LocalDockerContext
    Start-LocalDocker
    $projectFilter = 'label=com.docker.compose.project=vidstream-starter'
    $existingProject = & $script:docker ps -aq --filter $projectFilter
    if ($LASTEXITCODE -ne 0) { throw 'Could not check for an existing VidStream starter project.' }
    if ($existingProject) { throw 'An existing VidStream starter container already uses this project name. Locate its Compose file before running setup again.' }
    $existingVolumes = & $script:docker volume ls -q --filter $projectFilter
    if ($LASTEXITCODE -ne 0) { throw 'Could not check for existing VidStream starter data.' }
    if ($existingVolumes) { throw 'VidStream starter volumes already exist. Locate their Compose file before running setup again.' }
    $roleChoice = Read-SetupInteger 'Instance role: [1] Server, [2] Library node' 1 1 2
    $role = if ($roleChoice -eq 2) { 'node' } else { 'server' }
    $deployment = Read-DeploymentSettings (Get-SetupMemoryDefault) 0 '127.0.0.1' '127.0.0.1' $port
    $port = [int]$deployment.port
    $url = $deployment.url
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Parse($deployment.bind), $port)
    try { $listener.Start() }
    catch { throw "Port $port is unavailable at $($deployment.bind). Choose an available bind address and port in Start-Here." }
    finally { $listener.Stop() }

    Initialize-FolderPicker
    $folders = if ($role -eq 'node') { @(Get-ExistingFolder 'Choose the media folder for this node') } else { @(Read-StarterFolders) }
    if (-not $folders) { Write-Host 'Setup cancelled.'; return }

    $image = $defaultImage
    if ($env:VIDSTREAM_IMAGE) { $image = $env:VIDSTREAM_IMAGE }
    if ($image -notmatch '^[a-zA-Z0-9][a-zA-Z0-9._/:@-]*$') { throw 'VIDSTREAM_IMAGE must be a Docker image reference.' }
    if (-not $env:VIDSTREAM_IMAGE -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'Dockerfile') -PathType Leaf)) {
        $image = 'vidstream-starter:local'
        Write-Host 'Building VidStream from this checkout.'
        Build-CheckoutImage $image
    } else {
        Write-Host "Fetching $image..."
        & $script:docker pull $image
        if ($LASTEXITCODE -ne 0) { throw "Could not pull $image. Check the image name, registry access and network connection." }
    }

    $theme = 'light-table'
    $choice = Read-Host 'Theme [1 White, 2 Dark, 3 System] (Enter for White)'
    if ($choice -match '^(2|dark)$') { $theme = 'darkroom' }
    if ($choice -match '^(3|system)$') { $theme = 'system' }

    Assert-LocalDockerContext
    $editor = Join-Path $PSScriptRoot 'scripts\setup-compose.js'
    $editorArgs = @('--storage-dir', $portableDirectory, '--deployment', $deployment.memory, $deployment.swap,
        $deployment.bind, $deployment.address, $role, $image, "$port", $theme, '--') + $folders
    $yaml = Invoke-ComposeEditor $image $editor $editorArgs ([byte[]]@())
    if ([IO.Directory]::Exists($portableDirectory) -or [IO.File]::Exists($portableDirectory)) {
        throw "Storage already exists at $portableDirectory. Use its saved Compose file to reuse it."
    }
    foreach ($name in @('data', 'cache', 'originals')) {
        [IO.Directory]::CreateDirectory((Join-Path $portableDirectory $name)) | Out-Null
    }
    Write-Host "VidStream data and generated cache will be saved in $portableDirectory."
    $draft = Write-ValidatedDraft $yaml
    try {
        try { [IO.File]::Move($draft, $composeFile) }
        catch { throw "Could not create $composeFile. If this setup left only empty storage, move $portableDirectory aside before retrying." }
    } finally { Remove-Item -LiteralPath $draft -Force -ErrorAction SilentlyContinue }

    Assert-LocalDockerContext
    Enable-HostUpdater $image
    Write-Host "Starting VidStream at $url"
    Invoke-StarterCompose $composeFile @('up', '-d', '--pull', 'never')
    if ($LASTEXITCODE -ne 0) {
        throw "Compose could not start VidStream. Your settings are saved at $composeFile. Resolve the Docker error above, then start the saved Compose project."
    }
    $code = $null
    for ($attempt = 0; $attempt -lt 15 -and -not $code; $attempt++) {
        try { $logs = Invoke-StarterCompose $composeFile @('logs', '--tail', '100', 'stream') 2>$null }
        catch { $logs = @() }
        foreach ($line in $logs) {
            if ($line -match 'Owner setup code:\s+(\S+)') { $code = $Matches[1]; break }
        }
        if (-not $code) { Start-Sleep -Seconds 2 }
    }
    if ($code) { Write-Host "Owner setup code: $code" }
    else { Write-Host 'Read the owner setup code in Docker Desktop under the VidStream stream container logs.' }
    Write-Host "Open $url and use the owner setup code to finish. Settings are saved at $composeFile."
    try { Start-Process $url } catch { Write-Host "Open $url in your browser." }
}

function ConvertTo-NativeArgument([string]$value) {
    $escaped = [regex]::Replace($value, '(\\*)"', '$1$1\"')
    return '"' + [regex]::Replace($escaped, '(\\+)$', '$1$1') + '"'
}

function Invoke-StorageDocker([string[]]$arguments, [byte[]]$inputBytes, [int]$timeoutMilliseconds = 30000) {
    $argumentString = ($arguments | ForEach-Object { ConvertTo-NativeArgument $_ }) -join ' '
    $info = [Diagnostics.ProcessStartInfo]::new($script:docker, $argumentString)
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = $utf8
    $info.StandardErrorEncoding = $utf8
    $process = [Diagnostics.Process]::Start($info)
    try {
        $output = $process.StandardOutput.ReadToEndAsync()
        $errors = $process.StandardError.ReadToEndAsync()
        $stdin = $process.StandardInput.BaseStream
        try {
            if ($inputBytes.Length) { $stdin.Write($inputBytes, 0, $inputBytes.Length) }
        } finally { $stdin.Dispose() }
        if (-not $process.WaitForExit($timeoutMilliseconds)) {
            if (-not $process.HasExited) { $process.Kill() }
            throw 'The Docker helper timed out.'
        }
        if ($process.ExitCode -ne 0) {
            $message = $errors.Result.Trim()
            if ($message) { throw $message }
            throw 'The Docker helper could not run with the existing local VidStream image.'
        }
        return $output.Result
    } finally { $process.Dispose() }
}

function Invoke-ComposeEditor([string]$image, [string]$editor, [string[]]$editorArgs, [byte[]]$original) {
    if (-not (Test-Path -LiteralPath $editor -PathType Leaf)) { throw 'Keep Start-Here.bat with the VidStream source files.' }
    $mount = 'type=bind,"source=' + $editor + '",target=/tmp/vidstream-setup-compose.js,readonly'
    $arguments = @('run', '--rm', '-i', '--pull', 'never', '--network', 'none', '--mount', $mount,
        '--entrypoint', 'node', $image, '/tmp/vidstream-setup-compose.js') + $editorArgs
    $result = Invoke-StorageDocker $arguments $original
    if (-not $result) { throw 'The Compose editor returned no content.' }
    return $result
}

function Edit-MediaFolders {
    if (-not (Test-Path -LiteralPath $composeFile -PathType Leaf)) {
        throw "No starter configuration was found at $composeFile. Choose first-time setup first."
    }
    Assert-PlainComposeFile
    $editor = Join-Path $PSScriptRoot 'scripts\setup-compose.js'
    if (-not (Test-Path -LiteralPath $editor -PathType Leaf)) { throw 'Keep Start-Here.bat with the rest of the VidStream download.' }
    $script:docker = Find-DockerCli
    if (-not $script:docker) { throw "Docker Desktop is required to edit the saved project. See $dockerHelp" }

    Assert-LocalDockerContext
    Start-LocalDocker -RequireRunning
    $lockPath = Join-Path $setupDirectory '.vidstream-edit.lock'
    try {
        $lock = [IO.File]::Open($lockPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    } catch [IO.IOException] {
        throw "Could not lock the starter configuration at $lockPath. Check whether another starter window is editing it."
    }
    try {
        Assert-PlainComposeFile
        $original = [IO.File]::ReadAllBytes($composeFile)
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $originalHash = [BitConverter]::ToString($sha.ComputeHash($original)).Replace('-', '') }
        finally { $sha.Dispose() }
        $images = @(Invoke-StarterCompose $composeFile @('config', '--images', 'stream'))
        if ($LASTEXITCODE -ne 0 -or $images.Count -ne 1 -or $images[0] -notmatch '^[a-zA-Z0-9][a-zA-Z0-9._/:@-]*$') {
            throw 'Could not identify the existing VidStream stream image.'
        }
        Assert-LocalDockerContext
        $currentRole = Get-EffectiveRole $images[0] $editor $original
        if ($currentRole -eq 'node') { throw 'Change this instance to Server in VidStream before editing the library list.' }
        $paths = Invoke-ComposeEditor $images[0] $editor @('--list-folders') $original
        $existing = @($paths -split '\r?\n' | Where-Object { $_ })
        Initialize-FolderPicker
        $selected = @(Read-StarterFolders $existing)
        if (-not $selected.Count) { Write-Host 'Media folders unchanged.'; return }
        if (($existing -join "`n") -eq ($selected -join "`n")) { Write-Host 'Media folders unchanged.'; return }
        $currentRole = Get-EffectiveRole $images[0] $editor $original
        if ($currentRole -eq 'node') { throw 'This instance is now a library node. No changes were saved.' }
        $editorArgs = @('--set-folders', $portableDirectory, $currentRole, '--') + $selected
        $yaml = Invoke-ComposeEditor $images[0] $editor $editorArgs $original
        $draft = Write-ValidatedDraft $yaml
        try {
            Assert-PlainComposeFile
            if ((Get-FileHash -LiteralPath $composeFile -Algorithm SHA256).Hash -ne $originalHash) {
                throw 'The Compose file changed during setup. Run Manage media folders again.'
            }
            [IO.File]::Replace($draft, $composeFile, [NullString]::Value)
        } finally { Remove-Item -LiteralPath $draft -Force -ErrorAction SilentlyContinue }
    } finally {
        $lock.Dispose()
        Remove-Item -LiteralPath $lockPath -Force -ErrorAction SilentlyContinue
    }

    Write-Host "Saved the media folder list to $composeFile."
    if ((Read-Host 'Recreate VidStream now to apply the mounts? [y/N]') -match '^(y|yes)$') {
        Invoke-LockedLifecycle { Start-ExistingVidStream }
    } else {
        Write-Host 'Choose Start existing VidStream when you are ready to apply the mounts.'
    }
}

function Get-EffectiveRole([string]$image, [string]$editor, [byte[]]$original) {
    $containers = @(Invoke-StarterCompose $composeFile @('ps', '-q', '--status', 'running', 'stream'))
    if ($LASTEXITCODE -ne 0 -or $containers.Count -ne 1) {
        throw 'Choose Start existing VidStream so the launcher can check its current role before editing folders.'
    }
    $source = 'fetch("http://127.0.0.1:4000/health",{signal:AbortSignal.timeout(3000)}).then(r=>r.json()).then(d=>{if(!d.ok)throw Error();console.log(d.role||"legacy")}).catch(()=>process.exitCode=1)'
    try {
        $result = (Invoke-StorageDocker @('exec', $containers[0], 'node', '-e', $source) ([byte[]]@()) 5000).Trim()
    } catch { throw 'Could not check the VidStream role. Wait until the saved project is healthy and try again.' }
    if ($result -in @('node', 'server')) { return $result }
    if ($result -eq 'legacy') { return (Invoke-ComposeEditor $image $editor @('--role') $original).Trim() }
    throw 'VidStream returned an unrecognized role.'
}

function Set-ExistingDeployment {
    Initialize-ExistingProject -RequireRunning
    $editor = Join-Path $PSScriptRoot 'scripts\setup-compose.js'
    $images = @(Invoke-StarterCompose $composeFile @('config', '--images', 'stream'))
    if ($LASTEXITCODE -ne 0 -or $images.Count -ne 1 -or $images[0] -notmatch '^[a-zA-Z0-9][a-zA-Z0-9._/:@-]*$') {
        throw 'Could not identify the existing VidStream stream image.'
    }
    $original = [IO.File]::ReadAllBytes($composeFile)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $fingerprint = [BitConverter]::ToString($sha.ComputeHash($original)).Replace('-', '') }
    finally { $sha.Dispose() }
    $current = (Invoke-ComposeEditor $images[0] $editor @('--deployment-summary') $original).Trim() -split '\r?\n'
    $deployment = Read-DeploymentSettings ([int]$current[0]) ([int]$current[1]) $current[2] $current[3] ([int]$current[4])
    $editorArgs = @('--configure', $deployment.memory, $deployment.swap, $deployment.bind, $deployment.address, $deployment.port)
    $yaml = Invoke-ComposeEditor $images[0] $editor $editorArgs $original
    $draft = Write-ValidatedDraft $yaml
    try {
        Assert-PlainComposeFile
        if ((Get-FileHash -LiteralPath $composeFile -Algorithm SHA256).Hash -ne $fingerprint) {
            throw 'The Compose file changed during setup. Run Configure memory and access again.'
        }
        [IO.File]::Replace($draft, $composeFile, [NullString]::Value)
    } finally { Remove-Item -LiteralPath $draft -Force -ErrorAction SilentlyContinue }

    Write-Host "Saved RAM and access settings at $composeFile. New address: $($deployment.url)"
    if ((Read-Host 'Apply now? VidStream will restart and reuse its saved media mounts, catalog and cache. [y/N]') -match '^(y|yes)$') {
        Invoke-StarterCompose $composeFile @('up', '-d', '--pull', 'never', '--wait', 'stream') | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'Could not apply the saved settings. Review the Docker error above.' }
    } else {
        Write-Host 'Choose Start existing VidStream when you are ready to apply these settings.'
    }
}

function Assert-PlainComposeFile {
    $file = Get-Item -LiteralPath $composeFile -Force
    if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Use the starter Compose file itself, without a symbolic link or other reparse point.'
    }
}

function Invoke-LockedLifecycle([scriptblock]$action) {
    Assert-PlainComposeFile
    $lockPath = Join-Path $setupDirectory '.vidstream-edit.lock'
    $lock = [IO.File]::Open($lockPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { & $action } finally {
        $lock.Dispose()
        Remove-Item -LiteralPath $lockPath -Force -ErrorAction SilentlyContinue
    }
}

function Initialize-ExistingProject([switch]$RequireRunning) {
    Assert-PlainComposeFile
    $script:docker = Find-DockerCli
    if (-not $script:docker) { throw "Docker Desktop is required. See $dockerHelp" }
    Assert-LocalDockerContext
    Start-LocalDocker -RequireRunning:$RequireRunning
    $containers = @(& $script:docker ps -aq --filter 'label=com.docker.compose.project=vidstream-starter' --filter 'label=com.docker.compose.service=stream' --filter 'label=com.docker.compose.oneoff=False')
    if ($LASTEXITCODE -ne 0) { throw 'Could not verify the current VidStream project.' }
    foreach ($container in $containers) {
        $configuration = & $script:docker inspect --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' $container
        if ($LASTEXITCODE -ne 0 -or $configuration -ne $composeFile) {
            throw "The existing project used a different Compose path or added overrides ($configuration). Use that exact configuration."
        }
    }
}

function Stop-ExistingVidStream {
    $timeout = 300
    $running = @(Invoke-StarterCompose $composeFile @('ps', '-q', '--status', 'running', 'stream'))
    if ($LASTEXITCODE -ne 0) { throw 'Could not check whether the VidStream service is running.' }
    foreach ($container in $running) {
        $configured = & $script:docker inspect --format '{{.Config.StopTimeout}}' $container
        if ($LASTEXITCODE -ne 0) { throw 'Could not read the configured stop timeout.' }
        $seconds = 0
        if ([int]::TryParse($configured, [ref]$seconds)) { $timeout = [Math]::Max($timeout, $seconds) }
    }
    Invoke-StarterCompose $composeFile @('stop', '--timeout', "$timeout", 'stream') | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'VidStream could not be stopped.' }
    foreach ($container in $running) {
        $exitCode = & $script:docker inspect --format '{{.State.ExitCode}}' $container
        if ($LASTEXITCODE -ne 0 -or "$exitCode" -ne '0') {
            throw "VidStream exited with status $exitCode. Review its logs and verify the cache before copying."
        }
    }
    $running = @(Invoke-StarterCompose $composeFile @('ps', '-q', '--status', 'running', 'stream'))
    if ($LASTEXITCODE -ne 0 -or $running) { throw 'The VidStream service is still running or could not be checked.' }
}

function Start-ExistingVidStream {
    Initialize-ExistingProject
    $saved = [IO.File]::ReadAllText($composeFile)
    if ($saved -match '(?m)^x-vidstream-bootstrap: true\r?$') {
        if (-not (Test-Path -LiteralPath $portableDirectory)) {
            $stage = Join-Path $setupDirectory ('.vidstream-portable.' + [guid]::NewGuid().ToString('N'))
            [IO.Directory]::CreateDirectory($stage) | Out-Null
            foreach ($name in @('data', 'cache', 'originals')) {
                [IO.Directory]::CreateDirectory((Join-Path $stage $name)) | Out-Null
            }
            [IO.Directory]::Move($stage, $portableDirectory)
        }
        foreach ($part in @($portableDirectory, (Join-Path $portableDirectory 'data'), (Join-Path $portableDirectory 'cache'), (Join-Path $portableDirectory 'originals'))) {
            if (-not [IO.Directory]::Exists($part) -or ((Get-Item -LiteralPath $part -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw 'Restore complete portable storage before starting this exported configuration.'
            }
        }
        $draft = Write-ValidatedDraft ($saved -replace '(?m)^x-vidstream-bootstrap: true\r?\n', '')
        try {
            if ([IO.File]::ReadAllText($composeFile) -cne $saved) { throw 'The Compose file changed. Reopen Start-Here.' }
            [IO.File]::Replace($draft, $composeFile, [NullString]::Value)
        } finally { Remove-Item -LiteralPath $draft -Force -ErrorAction SilentlyContinue }
    }
    $images = @(Invoke-StarterCompose $composeFile @('config', '--images', 'stream'))
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the saved image from Docker Compose.' }
    if ($images.Count -eq 1 -and $images[0] -eq 'vidstream-starter:local') {
        & $script:docker image inspect $images[0] 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) {
            if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'Dockerfile') -PathType Leaf)) {
                throw 'Build or load the VidStream image before starting the saved project.'
            }
            Write-Host 'Building the missing local image from this checkout.'
            Build-CheckoutImage $images[0]
        }
    }
    Enable-HostUpdater $images[0]
    Invoke-StarterCompose $composeFile @('up', '-d', '--pull', 'never', '--wait', 'stream') | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Could not start the saved project. Make sure its image and media mount paths are available.' }
    Write-Host "Started VidStream with its saved settings at $composeFile."
}

function Find-HostPython {
    foreach ($name in @('py.exe', 'python.exe')) {
        $launcher = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if (-not $launcher) { continue }
        $pythonArgs = @('-c', 'import sys; print(sys.executable) if sys.version_info >= (3, 8) else sys.exit(1)')
        if ($name -eq 'py.exe') { $pythonArgs = @('-3') + $pythonArgs }
        try { $found = & $launcher.Source @pythonArgs 2>$null } catch { continue }
        if ($LASTEXITCODE -eq 0 -and $found -and [IO.File]::Exists($found)) { return $found }
    }
}
function Grant-WebMediaFolder {
    Assert-PlainComposeFile
    $python = Find-HostPython
    if (-not $python) { throw 'Web installation controls require Python 3.8 or newer.' }
    Initialize-FolderPicker
    $folder = Get-ExistingFolder 'Choose a media directory whose subdirectories the signed-in owner may browse and mount'
    if (-not $folder) { return }
    & $python (Join-Path $PSScriptRoot 'scripts\host_management.py') --install $setupDirectory --approve $folder
    if ($LASTEXITCODE -ne 0) { throw 'The folder was not approved.' }
    Write-Host "Available in the web folder picker: $folder"
}

function Enable-HostUpdater([string]$image) {
    $mailbox = Join-Path $setupDirectory '.vidstream-updater'
    [IO.Directory]::CreateDirectory($mailbox) | Out-Null
    if ((Get-Item -LiteralPath $mailbox -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'The updater folder must be a real directory.'
    }
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl.SetOwner($owner)
    foreach ($sid in @($owner, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'))) {
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl',
            'ContainerInherit, ObjectInherit', 'None', 'Allow'))
    }
    Set-Acl -LiteralPath $mailbox -AclObject $acl
    if ($image -ne 'vidstream-starter:local' -and $image -notmatch '^(?:docker\.io/)?5u8han/vidstream:[a-zA-Z0-9_.-]+$') { return }
    $python = Find-HostPython
    if (-not $python) {
        Write-Host 'Web installation controls need Python 3.8+ on this host. Start-Here remains available.'
        return
    }
    Assert-PlainComposeFile
    $fingerprint = (Get-FileHash -LiteralPath $composeFile -Algorithm SHA256).Hash
    $original = [IO.File]::ReadAllBytes($composeFile)
    $editor = Join-Path $PSScriptRoot 'scripts\setup-compose.js'
    $yaml = Invoke-ComposeEditor $image $editor @('--enable-updater') $original
    if ($yaml -cne $utf8.GetString($original)) {
        $draft = Write-ValidatedDraft $yaml
        try {
            Assert-PlainComposeFile
            if ((Get-FileHash -LiteralPath $composeFile -Algorithm SHA256).Hash -ne $fingerprint) {
                throw 'The Compose file changed while attaching in-app updates. Reopen Start-Here.'
            }
            [IO.File]::Replace($draft, $composeFile, [NullString]::Value)
        } finally { Remove-Item -LiteralPath $draft -Force -ErrorAction SilentlyContinue }
    }
    $helper = Join-Path $PSScriptRoot 'scripts\update-helper.py'
    $helperArgs = @('--source', $PSScriptRoot, '--install', $setupDirectory, '--docker', $script:docker, '--endpoint', $script:selectedDockerEndpoint, '--detach')
    if ($env:VIDSTREAM_HELPER_CHILD -ne '1' -and $image -eq 'vidstream-starter:local' -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot '.git'))) {
        & $python $helper @helperArgs
    }
    & $python $helper @helperArgs --manage
    if ($LASTEXITCODE -ne 0) { Write-Warning 'Could not start the host helper. Start-Here updates remain available.' }
}

function Update-ExistingVidStream {
    $git = Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $git) { throw 'Install Git to update a VidStream checkout.' }
    $top = & $git.Source -C $PSScriptRoot rev-parse --show-toplevel
    if ($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($top) -ne [IO.Path]::GetFullPath($PSScriptRoot)) {
        throw 'Open Start-Here from the root of your VidStream Git checkout.'
    }
    $branch = & $git.Source -C $PSScriptRoot symbolic-ref --quiet --short HEAD
    if ($LASTEXITCODE -ne 0 -or $branch -cne 'main') { throw 'Switch this checkout to main before updating.' }
    $remote = & $git.Source -C $PSScriptRoot remote get-url origin
    if ($LASTEXITCODE -ne 0 -or $remote -notmatch '^(https://github\.com/|git@github\.com:|ssh://git@github\.com/)5u8han/VidStream(\.git)?$') {
        throw 'Automatic updates require the official 5u8han/VidStream GitHub origin.'
    }
    $changes = @(& $git.Source -C $PSScriptRoot status --porcelain --untracked-files=no)
    if ($LASTEXITCODE -ne 0) { throw 'Could not check the checkout for local changes.' }
    if ($changes.Count) { throw 'Save your tracked source edits before using the updater.' }
    Initialize-ExistingProject
    $fingerprint = (Get-FileHash -LiteralPath $composeFile -Algorithm SHA256).Hash
    $images = @(Invoke-StarterCompose $composeFile @('config', '--images', 'stream'))
    if ($LASTEXITCODE -ne 0 -or $images.Count -ne 1 -or $images[0] -ne 'vidstream-starter:local') {
        throw 'The updater supports starter installations built from this checkout. Update your saved registry or custom image separately.'
    }
    $image = $images[0]
    Write-Host 'Checking GitHub main for updates.'
    & $git.Source -C $PSScriptRoot fetch --no-tags --no-recurse-submodules origin '+refs/heads/main:refs/remotes/origin/main'
    if ($LASTEXITCODE -ne 0) { throw 'Could not fetch GitHub main. The existing service is still available.' }
    $branch = & $git.Source -C $PSScriptRoot symbolic-ref --quiet --short HEAD
    if ($LASTEXITCODE -ne 0 -or $branch -cne 'main') {
        throw 'The checked-out branch changed during the update. Switch to main and try again.'
    }
    $current = & $git.Source -C $PSScriptRoot rev-parse HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the current commit.' }
    $target = & $git.Source -C $PSScriptRoot rev-parse --verify 'refs/remotes/origin/main^{commit}'
    if ($LASTEXITCODE -ne 0) { throw 'Could not verify the fetched GitHub commit.' }
    & $git.Source -C $PSScriptRoot merge-base --is-ancestor $current $target
    if ($LASTEXITCODE -ne 0) { throw 'Local main is ahead of or has diverged from GitHub main. Resolve it before updating.' }
    if ($target -ne $current) {
        & $git.Source -C $PSScriptRoot -c merge.autostash=false merge --ff-only --no-overwrite-ignore $target
        if ($LASTEXITCODE -ne 0) { throw 'Could not fast-forward safely. Review the Git error above.' }
    }

    $short = $target.Substring(0, 12)
    $running = @(Invoke-StarterCompose $composeFile @('ps', '-q', '--status', 'running', 'stream'))
    if ($LASTEXITCODE -ne 0 -or $running.Count -gt 1) { throw 'Could not identify the running service.' }
    if ($running.Count -eq 1) {
        $state = & $script:docker inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}} {{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' $running[0]
        if ($LASTEXITCODE -ne 0) { throw 'Could not verify the running service.' }
        if ($state -in @("$target healthy", "$target running")) {
            Write-Host "VidStream is already running the latest build ($short). To reconnect in-app updates, choose Start existing VidStream."
            return
        }
    }
    try {
        $revision = (Invoke-StorageDocker @('image', 'inspect', '--format', '{{index .Config.Labels "org.opencontainers.image.revision"}}', $image) ([byte[]]@())).Trim()
    } catch { $revision = '' }
    if ($revision -ne $target) {
        Write-Host "Building VidStream $short. The running service stays up during the build."
        try { Build-RevisionImage $image $target $git.Source }
        catch { throw "The new image did not build. The running container was kept. Retry Update VidStream to build the fetched version again.`n$($_.Exception.Message)" }
    }

    Assert-PlainComposeFile
    if ((Get-FileHash -LiteralPath $composeFile -Algorithm SHA256).Hash -ne $fingerprint) {
        throw 'The Compose file changed during the update. Reopen Start-Here to apply the current settings.'
    }
    Enable-HostUpdater $image
    Write-Host 'Applying the update with your saved Compose file and media mounts.'
    Invoke-StarterCompose $composeFile @('up', '-d', '--pull', 'never', '--wait', 'stream') | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'The image built, but the updated service did not become healthy. Check its logs in Docker. Your saved configuration and storage remain in place.' }
    Write-Host "Updated VidStream to $short."
}

function Prepare-PortableMove {
    Initialize-ExistingProject -RequireRunning
    $editor = Join-Path $PSScriptRoot 'scripts\setup-compose.js'
    $images = @(Invoke-StarterCompose $composeFile @('config', '--images', 'stream'))
    if ($LASTEXITCODE -ne 0 -or $images.Count -ne 1 -or $images[0] -notmatch '^[a-zA-Z0-9][a-zA-Z0-9._/:@-]*$') {
        throw 'Could not identify the local VidStream stream image.'
    }
    $original = [IO.File]::ReadAllBytes($composeFile)
    $layout = (Invoke-ComposeEditor $images[0] $editor @('--storage-status') $original).Trim()
    if ($layout -eq 'portable') {
        foreach ($name in @('data', 'cache', 'originals')) {
            if (-not [IO.Directory]::Exists((Join-Path $portableDirectory $name))) { throw 'Restore the portable storage before preparing a move.' }
        }
        Stop-ExistingVidStream
        Write-Host "Copy $portableDirectory and $composeFile together. Copy or remap the source media separately."
        return
    }

    if ([IO.Directory]::Exists($portableDirectory) -or [IO.File]::Exists($portableDirectory)) {
        throw "Storage already exists at $portableDirectory. Move it out of the way before migrating."
    }
    if (-not $PrepareMove -and (Read-Host 'Stop VidStream and copy its Docker volumes to the local disk? The old volumes will be kept [y/N]') -notmatch '^(y|yes)$') { return }
    $draft = $null
    $stage = $null
    try {
        $original = [IO.File]::ReadAllBytes($composeFile)
        $fingerprint = (Get-FileHash -LiteralPath $composeFile -Algorithm SHA256).Hash
        $spec = @(Invoke-StarterCompose $composeFile @('config', '--format', 'json'))
        if ($LASTEXITCODE -ne 0 -or -not $spec) { throw 'Docker Compose could not read the saved storage configuration.' }
        $volumes = (Invoke-ComposeEditor $images[0] $editor @('--legacy-volume-names', $portableDirectory) ($utf8.GetBytes($spec -join "`n"))).Trim() -split '\r?\n'
        if ($volumes.Count -ne 3) { throw 'The existing storage could not be identified.' }
        foreach ($volume in $volumes) {
            & $script:docker volume inspect $volume | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "The existing volume $volume is missing." }
        }
        $draft = Write-ValidatedDraft (Invoke-ComposeEditor $images[0] $editor @('--portable') $original)
        Stop-ExistingVidStream
        foreach ($volume in $volumes) {
            $active = @(& $script:docker ps -q --filter "volume=$volume")
            if ($LASTEXITCODE -ne 0 -or $active) { throw "Stop any running containers that use $volume before copying." }
        }
        $stage = Join-Path $setupDirectory ('.vidstream-portable.' + [guid]::NewGuid().ToString('N'))
        [IO.Directory]::CreateDirectory($stage) | Out-Null
        $arguments = @('run', '--rm', '--pull', 'never', '--network', 'none', '--user', '0:0')
        $parts = @('data', 'cache', 'originals')
        for ($i = 0; $i -lt 3; $i++) {
            $arguments += @('--mount', ('type=volume,source=' + $volumes[$i] + ',target=/vidstream-source/' + $parts[$i] + ',readonly,volume-nocopy'))
        }
        $copy = 'for name in data cache originals; do mkdir -m 700 "/vidstream-portable/$name"; cp -a --no-preserve=ownership "/vidstream-source/$name/." "/vidstream-portable/$name/"; done; sync -f /vidstream-portable'
        $arguments += @('--mount', ('type=bind,"source=' + $stage + '",target=/vidstream-portable'), '--entrypoint', 'sh', $images[0], '-eu', '-c', $copy)
        $null = Invoke-StorageDocker $arguments ([byte[]]@()) -1
        foreach ($volume in $volumes) {
            $active = @(& $script:docker ps -q --filter "volume=$volume")
            if ($LASTEXITCODE -ne 0 -or $active) { throw "A running container used $volume during the copy. Stop it and retry." }
        }
        [IO.File]::WriteAllBytes((Join-Path $stage 'compose.before-portable.yaml'), $original)
        Assert-PlainComposeFile
        if ((Get-FileHash -LiteralPath $composeFile -Algorithm SHA256).Hash -ne $fingerprint) {
            throw 'The Compose file changed during migration. The old volumes remain available.'
        }
        [IO.Directory]::Move($stage, $portableDirectory)
        $stage = $null
        try { [IO.File]::Replace($draft, $composeFile, [NullString]::Value) }
        catch { throw "Could not activate the portable Compose file. Keep the copy at $portableDirectory, move it aside before retrying, and retain the old Compose file and volumes." }
        $draft = $null
        Write-Host "VidStream is stopped. Copy $portableDirectory and $composeFile together. The previous named volumes remain available."
    } finally {
        if ($draft) { Remove-Item -LiteralPath $draft -Force -ErrorAction SilentlyContinue }
        if ($stage) { Write-Host "A partial copy is retained for inspection at $stage. The previous volumes are still available." }
    }
}

try {
    if ($env:OS -ne 'Windows_NT') { throw 'Run Start-Here.sh on macOS or Linux.' }
    $setupDirectory = $PSScriptRoot
    $legacyDirectory = Join-Path $HOME 'VidStream-setup'
    if ($env:VIDSTREAM_INSTALL_DIR) {
        if (-not (Test-AbsoluteWindowsPath $env:VIDSTREAM_INSTALL_DIR)) {
            throw 'VIDSTREAM_INSTALL_DIR must be an absolute Windows drive or UNC directory path.'
        }
        $setupDirectory = [IO.Path]::GetFullPath($env:VIDSTREAM_INSTALL_DIR)
    } elseif (-not (Test-Path -LiteralPath (Join-Path $setupDirectory 'compose.yaml')) -and
              (Test-Path -LiteralPath (Join-Path $legacyDirectory 'compose.yaml'))) {
        $setupDirectory = $legacyDirectory
    }
    $composeFile = Join-Path $setupDirectory 'compose.yaml'
    $portableDirectory = Join-Path $setupDirectory 'vidstream-local'
    if ($PrepareMove) { Invoke-LockedLifecycle { Prepare-PortableMove }; exit 0 }
    if ($StopOnly) { Invoke-LockedLifecycle { Initialize-ExistingProject -RequireRunning; Stop-ExistingVidStream }; exit 0 }
    if ($UpdateOnly) { Invoke-LockedLifecycle { Update-ExistingVidStream }; exit 0 }
    switch (Read-StarterAction (Test-Path -LiteralPath $composeFile -PathType Leaf)) {
        '1' { Start-FirstTimeSetup }
        '2' { Edit-MediaFolders }
        '3' { Invoke-LockedLifecycle { Start-ExistingVidStream } }
        '4' { Invoke-LockedLifecycle { Initialize-ExistingProject -RequireRunning; Stop-ExistingVidStream } }
        '5' { Invoke-LockedLifecycle { Prepare-PortableMove } }
        '6' { Invoke-LockedLifecycle { Set-ExistingDeployment } }
        '7' { Invoke-LockedLifecycle { Update-ExistingVidStream } }
        '8' { Grant-WebMediaFolder }
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
