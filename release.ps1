<#
.SYNOPSIS
  Release CLI for Spoons and Forks — builds Desktop + Android apps and publishes.

.PARAMETER Version
  Semantic version to release (e.g. "0.5.0"). Required unless interactive mode.

.PARAMETER Tauri
  Build the Tauri desktop installer (.msi/.exe on Windows).

.PARAMETER Android
  Build the Android APK/AAB.

.PARAMETER AndroidTarget
  ABI(s) to build, comma-separated (default "aarch64" - modern phones).
  Building all 4 ABIs multiplies Rust compile time; only add others
  (armv7, i686, x86_64) when you need them, e.g. "aarch64,x86_64".

.PARAMETER Aab
  Build an AAB (Play Store) instead of an APK. Default is APK only;
  building both formats doubles Gradle packaging/R8 work.

.PARAMETER NoMinify
  Skip R8 minification for the Android release build. Much faster but a
  larger, unobfuscated APK. Local test builds only.

.PARAMETER PruneStaleTargets
  Delete cargo target dirs for Android ABIs not in -AndroidTarget
  (reclaims GBs of disk; fully regenerable on demand).

.PARAMETER GitCommit
  Create a git commit for this release.

.PARAMETER GitPush
  Push the commit to GitHub.

.PARAMETER SkipVersionSync
  Skip bumping version files. Useful if you already bumped them manually.

.PARAMETER DryRun
  Print what would be done without actually doing it.

.PARAMETER Draft
  Create the GitHub release as a draft (not publicly visible).

.PARAMETER CommitMessage
  Override the default commit message.
#>

param(
    [string]$Version = "",
    [switch]$Tauri,
    [switch]$Android,
    [switch]$GitCommit,
    [switch]$GitPush,
    [switch]$SkipVersionSync,
    [switch]$DryRun,
    [switch]$Draft,
    [string]$CommitMessage = "",
    [string]$AndroidTarget = "aarch64",
    [switch]$Aab,
    [switch]$NoMinify,
    [switch]$PruneStaleTargets
)

$ErrorActionPreference = "Stop"

# ---- Project layout ----------------------------------------------------------

$ScriptDir = $PSScriptRoot
$ProjectRoot = $ScriptDir
while ($ProjectRoot -and -not (Test-Path (Join-Path $ProjectRoot "package.json"))) {
    $parent = Split-Path -Parent $ProjectRoot
    if ($parent -eq $ProjectRoot) { $ProjectRoot = $null; break }
    $ProjectRoot = $parent
}
if (-not $ProjectRoot) {
    throw "Could not locate project root (no package.json found in '$ScriptDir' or any parent directory)."
}
Set-Location $ProjectRoot

# ---- Helpers -----------------------------------------------------------------

function Write-Section {
    param([string]$Message)
    Write-Host ""
    Write-Host "== $Message ==" -ForegroundColor Cyan
}

function Test-SemVer {
    param([string]$InputVersion)
    return $InputVersion -match '^\d+\.\d+\.\d+(-[A-Za-z0-9.-]+)?$'
}

function Invoke-Step {
    param([string]$Label, [scriptblock]$Action)
    Write-Host ""
    Write-Host "-> $Label" -ForegroundColor Yellow
    if ($DryRun) {
        Write-Host "   Dry run: skipped" -ForegroundColor DarkYellow
        return
    }
    & $Action
}

function Invoke-External {
    param(
        [string]$FilePath,
        [string[]]$ArgumentList,
        [string]$WorkingDirectory = $ProjectRoot
    )
    if ($DryRun) {
        $joined = ($ArgumentList | ForEach-Object {
            if ($_ -match '\s') { '"' + $_ + '"' } else { $_ }
        }) -join ' '
        Write-Host "   Dry run command: $FilePath $joined" -ForegroundColor DarkYellow
        return
    }
    Push-Location $WorkingDirectory
    try {
        & $FilePath @ArgumentList
        if ($LASTEXITCODE -ne 0) {
            throw "Command failed with exit code ${LASTEXITCODE}: $FilePath $($ArgumentList -join ' ')"
        }
    }
    finally {
        Pop-Location
    }
}

function Update-JsonVersion {
    param([string]$Path, [string]$InputVersion)
    $json = Get-Content $Path -Raw | ConvertFrom-Json
    # Skip the write when already at the target version: rewriting bumps the
    # mtime and reformats the file, which makes tauri-build rerun and Cargo
    # recompile the app crate for nothing.
    if ($json.version -eq $InputVersion) { return }
    $json.version = $InputVersion
    $json | ConvertTo-Json -Depth 100 | Set-Content $Path
    Write-Host "   updated  $Path" -ForegroundColor Green
}

function Update-RegexReplace {
    param([string]$Path, [string]$Pattern, [string]$Replacement)
    $content = Get-Content $Path -Raw
    if (-not [regex]::IsMatch($content, $Pattern, [System.Text.RegularExpressions.RegexOptions]::Multiline)) {
        throw "Failed to find pattern $Pattern in $Path"
    }
    $updated = [regex]::Replace($content, $Pattern, $Replacement, [System.Text.RegularExpressions.RegexOptions]::Multiline)
    if ($updated -eq $content) { return }
    Set-Content $Path $updated
    Write-Host "   updated  $Path" -ForegroundColor Green
}

function Set-PropertyLine {
    # Upsert "name=value" in a properties-style line array (idempotent).
    param([string[]]$Lines, [string]$Name, [string]$Value)
    $line = "$Name=$Value"
    $found = $false
    $out = foreach ($l in $Lines) {
        if ($l -match "^\s*$([regex]::Escape($Name))\s*=") { $found = $true; $line } else { $l }
    }
    if (-not $found) { $out += $line }
    return @($out)
}

function Sync-VersionFiles {
    param([string]$InputVersion)
    Update-JsonVersion (Join-Path $ProjectRoot "package.json") $InputVersion
    Update-JsonVersion (Join-Path $ProjectRoot "src-tauri/tauri.conf.json") $InputVersion
    Update-RegexReplace (Join-Path $ProjectRoot "src-tauri/Cargo.toml") '(?m)^version = "[^"]*"' ('version = "{0}"' -f $InputVersion)
}

function Assert-Command {
    param([string]$Cmd)
    if (-not (Get-Command $Cmd -ErrorAction SilentlyContinue)) {
        throw "Required command not found: $Cmd. Please install it and retry."
    }
}

function Resolve-JavaHome {
    if ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME "bin\java.exe"))) {
        return $env:JAVA_HOME
    }
    # JAVA_HOME can be left behind after a JDK upgrade/uninstall. Recover by
    # finding the newest installed Temurin JDK instead of failing the build.
    foreach ($root in @("C:\Program Files\Eclipse Adoptium", "C:\Program Files\Java")) {
        $dirs = Get-ChildItem $root -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending
        foreach ($dir in $dirs) {
            if (Test-Path (Join-Path $dir.FullName "bin\java.exe")) { return $dir.FullName }
        }
    }
    return $null
}

function Read-Choice {
    param([string]$Prompt, [bool]$DefaultValue = $true)
    $suffix = if ($DefaultValue) { "[Y/n]" } else { "[y/N]" }
    $answer = Read-Host "$Prompt $suffix"
    if ([string]::IsNullOrWhiteSpace($answer)) { return $DefaultValue }
    return $answer.Trim().ToLowerInvariant() -in @("y", "yes")
}

function Get-KeystoreSha1 {
    param(
        [string]$KeytoolPath,
        [string]$KeystorePath,
        [string]$Alias,
        [string]$StorePass,
        [string]$KeyPass
    )
    if (-not (Test-Path $KeystorePath)) { return $null }
    $output = & $KeytoolPath -list -v -keystore $KeystorePath -alias $Alias -storepass $StorePass -keypass $KeyPass 2>&1
    $line = $output | Select-String 'SHA1:' | Select-Object -First 1
    if (-not $line) { return $null }
    return (($line -replace '.*SHA1:\s*', '').Trim())
}

function Get-EnvValue {
    param([string]$Path, [string]$Name)
    if (-not (Test-Path $Path)) { return "" }
    $line = Get-Content $Path | Where-Object { $_ -match "^\s*$([regex]::Escape($Name))\s*=" } | Select-Object -First 1
    if (-not $line) { return "" }
    return (($line -replace "^\s*$([regex]::Escape($Name))\s*=\s*", "").Trim().Trim('"'))
}

# ---- Interactive mode --------------------------------------------------------

$explicitActions = $Tauri -or $Android -or $GitCommit -or $GitPush -or $SkipVersionSync
if (-not $explicitActions -and -not $Version) {
    Write-Section "Spoons and Forks Release CLI"

    do {
        $Version = Read-Host "Version (semver, e.g. 0.5.0)"
    } while (-not (Test-SemVer $Version))

    Write-Host ""
    Write-Host "Version: $Version" -ForegroundColor White

    $SkipVersionSync = -not (Read-Choice "Sync version files?" $true)

    $Tauri = Read-Choice "Build Tauri desktop installer?" $true

    $Android = Read-Choice "Build Android APK/AAB?" $true

    $GitCommit = Read-Choice "Create a git commit?" $true
    if ($GitCommit) {
        $defaultMsg = "release: v$Version"
        $entered = Read-Host "Commit message [$defaultMsg]"
        $CommitMessage = if ([string]::IsNullOrWhiteSpace($entered)) { $defaultMsg } else { $entered }
        $GitPush = Read-Choice "Push to GitHub?" $true
    }
}

# ---- Validation --------------------------------------------------------------

if (-not (Test-SemVer $Version)) {
    throw "Invalid version '$Version'. Use semver like 0.5.0 or 0.5.0-rc.1."
}
if (-not $CommitMessage) { $CommitMessage = "release: v$Version" }

Assert-Command "node"
Assert-Command "npm"
Assert-Command "git"
Assert-Command "cargo"
Assert-Command "rustup"

# ---- Summary ----------------------------------------------------------------

Write-Section "Release Summary"
Write-Host "  Version       : $Version"  -ForegroundColor White
Write-Host "  Commit msg    : $CommitMessage" -ForegroundColor White
Write-Host "  Tauri desktop : $Tauri"    -ForegroundColor White
Write-Host "  Android       : $Android"  -ForegroundColor White
if ($Android) {
    Write-Host "  Android target: $AndroidTarget ($(if ($Aab) { 'AAB' } else { 'APK' })$(if ($NoMinify) { ', no minify' } else { '' }))" -ForegroundColor White
}
Write-Host "  Git commit    : $GitCommit" -ForegroundColor White
Write-Host "  Git push      : $GitPush"  -ForegroundColor White
Write-Host "  Dry run       : $DryRun"   -ForegroundColor White

# ---- Step 1: Sync version files ---------------------------------------------

if (-not $SkipVersionSync) {
    Invoke-Step "Syncing version files to $Version" {
        Sync-VersionFiles $Version
    }
}

# ---- Step 2: Ensure bundle enabled + icon list ------------------------------

$tauriConfPath = Join-Path $ProjectRoot "src-tauri/tauri.conf.json"

Invoke-Step "Verifying Tauri bundle config" {
    $config = Get-Content $tauriConfPath -Raw | ConvertFrom-Json
    if (-not $config.bundle.active) {
        Update-RegexReplace $tauriConfPath '"active"\s*:\s*false' '"active": true'
    }
}

# ---- Step 3: Ensure icon list has the full set -----------------------------

if ($Tauri -or $Android) {
    Invoke-Step "Updating icon list in tauri.conf.json" {
        $iconReplacement = @'
"icon": [
    "icons/32x32.png",
    "icons/128x128.png",
    "icons/128x128@2x.png",
    "icons/icon.icns",
    "icons/icon.ico"
  ]
'@
        $content = Get-Content $tauriConfPath -Raw
        if ($content -match '"icon"\s*:\s*\[[^\]]*\]') {
            $replaced = $content -replace '"icon"\s*:\s*\[[^\]]*\]', $iconReplacement
            if ($replaced -ne $content) {
                Set-Content $tauriConfPath $replaced -NoNewline
            }
        }
    }
}

# ---- Step 4: Regenerate icons -----------------------------------------------

$sourceIcon = Join-Path $ProjectRoot "Icon.png"
if (($Tauri -or $Android) -and (Test-Path $sourceIcon)) {
    $generatedIcon = Join-Path $ProjectRoot "src-tauri/icons/icon.png"
    # Only regenerate when the source icon actually changed - touched icon
    # files invalidate downstream build steps for nothing.
    if ((-not (Test-Path $generatedIcon)) -or ((Get-Item $sourceIcon).LastWriteTime -gt (Get-Item $generatedIcon).LastWriteTime)) {
        Invoke-Step "Regenerating icons from Icon.png" {
            Invoke-External "npx.cmd" @("tauri", "icon", $sourceIcon)
        }
    } else {
        Write-Host "   icons up to date - skipping regeneration" -ForegroundColor DarkGray
    }
}

# ---- Step 5: Tauri desktop build (with updater signing) -------------------

if ($Tauri) {
    Invoke-Step "Building Tauri desktop app (signed)" {
        $env:TAURI_SIGNING_PRIVATE_KEY_PATH = Join-Path $ProjectRoot "updater.key"
        $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "spoonsandforks"
        try {
            Invoke-External "npm.cmd" @("run", "tauri", "build")
        } finally {
            Remove-Item "env:TAURI_SIGNING_PRIVATE_KEY_PATH" -ErrorAction SilentlyContinue
            Remove-Item "env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD" -ErrorAction SilentlyContinue
        }
    }
}

# ---- Step 5b: Verify Android keystore --------------------------------------

if ($Android) {
    $keystorePath = Join-Path $ProjectRoot "src-tauri/release-key.jks"
    $keystoreProps = Join-Path $ProjectRoot "src-tauri/gen/android/app/keystore.properties"
    if (-not (Test-Path $keystorePath)) {
        throw "Android keystore not found at $keystorePath. Generate it with:`n  keytool -genkey -v -keystore `"$keystorePath`" -keyalg RSA -keysize 2048 -validity 10000 -alias spoons-and-forks -storepass spoonsandforks -keypass spoonsandforks -dname `"CN=Spoons and Forks, OU=Dev, O=Spoons, L=NA, ST=NA, C=US`""
    }
    if (-not (Test-Path $keystoreProps)) {
        throw "keystore.properties not found at $keystoreProps. Create it with:`n  storeFile=../../../release-key.jks`n  storePassword=spoonsandforks`n  keyAlias=spoons-and-forks`n  keyPassword=spoonsandforks"
    }
    Write-Host "   keystore OK  $keystorePath" -ForegroundColor Green

    # Native Google Sign-In needs the Web client ID baked into the bundle.
    $googleClientId = Get-EnvValue (Join-Path $ProjectRoot ".env") "VITE_GOOGLE_WEB_CLIENT_ID"
    if (-not $googleClientId -or $googleClientId -like "your-*") {
        throw "VITE_GOOGLE_WEB_CLIENT_ID is missing in .env. Native Google Sign-In on Android needs the Google Web OAuth client ID, and it is baked in at build time."
    }
    Write-Host "   google client $googleClientId" -ForegroundColor Green
}

# ---- Step 6: Android build --------------------------------------------------

if ($Android) {
    $javaHome = Resolve-JavaHome
    if (-not $javaHome) {
        throw "No working JDK found. Install Temurin JDK 17+ or set JAVA_HOME to a valid JDK directory."
    }
    $env:JAVA_HOME = $javaHome
    Write-Host "   JAVA_HOME  $javaHome" -ForegroundColor Green

    # The generated Android project pins org.gradle.java.home. If that JDK was
    # uninstalled or upgraded, Gradle refuses to start, so drop the stale pin.
    $gradleProps = Join-Path $ProjectRoot "src-tauri/gen/android/gradle.properties"
    if (Test-Path $gradleProps) {
        $content = Get-Content $gradleProps
        $pruned = $content | Where-Object {
            if ($_ -match '^\s*org\.gradle\.java\.home=(.+)$') {
                $pinned = $Matches[1].Trim().Trim('"')
                return (Test-Path (Join-Path $pinned "bin\java.exe"))
            }
            return $true
        }
        if (($pruned -join "`n") -ne ($content -join "`n")) {
            Set-Content -Path $gradleProps -Value $pruned -Encoding UTF8
            Write-Host "   Removed stale org.gradle.java.home from gradle.properties" -ForegroundColor Yellow
        }

        # Kotlin 1.9's incremental cache fails when the Cargo registry (C:) and the
        # project (D:) live on different drives. Disable it for deterministic builds.
        if (-not (($pruned -join "`n") -match '(?m)^\s*kotlin\.incremental\s*=')) {
            Add-Content -Path $gradleProps -Value "`nkotlin.incremental=false"
            Write-Host "   Disabled Kotlin incremental compilation" -ForegroundColor Yellow
        }

        # Build-speed tuning (idempotent). Parallel task execution + a daemon
        # heap that fits R8/Gradle on this machine instead of the 2 GB default.
        # Deliberately no org.gradle.caching: the build cache lives in
        # GRADLE_USER_HOME on C: and this project's C: is nearly full.
        $lines = Get-Content $gradleProps
        $lines = Set-PropertyLine $lines "org.gradle.jvmargs" "-Xmx4096m -Dfile.encoding=UTF-8"
        $lines = Set-PropertyLine $lines "org.gradle.parallel" "true"
        Set-Content -Path $gradleProps -Value $lines -Encoding UTF8
    }

    # R8 minify toggle: makes the release buildType honor TAURI_NO_MINIFY=1
    # (set by -NoMinify) so fast local builds skip minification without
    # hand-editing the generated build.gradle.kts each time. Idempotent.
    $appGradle = Join-Path $ProjectRoot "src-tauri/gen/android/app/build.gradle.kts"
    if ((Test-Path $appGradle) -and (-not $DryRun)) {
        $bg = Get-Content $appGradle -Raw
        if ($bg -match 'isMinifyEnabled = true') {
            Set-Content $appGradle ($bg -replace 'isMinifyEnabled = true', 'isMinifyEnabled = System.getenv("TAURI_NO_MINIFY") != "1"')
            Write-Host "   Added TAURI_NO_MINIFY toggle to release buildType" -ForegroundColor Yellow
        }
    }

    # CARGO_HOME and the Gradle user home default to C:. When C: is nearly
    # full, builds thrash and can fail mid-link - say so up front.
    $cFreeGb = [math]::Round((((Get-PSDrive C -ErrorAction SilentlyContinue).Free) / 1GB), 1)
    if ($cFreeGb -lt 5) {
        Write-Host "   WARNING: only $cFreeGb GB free on C: (Cargo/Gradle caches live there). Free space, or point CARGO_HOME / GRADLE_USER_HOME at $ProjectRoot drive." -ForegroundColor Yellow
    }

    if ($PruneStaleTargets -and (-not $DryRun)) {
        $abiDirs = @{ "aarch64" = "aarch64-linux-android"; "armv7" = "armv7-linux-androideabi"; "i686" = "i686-linux-android"; "x86_64" = "x86_64-linux-android" }
        $keepDirs = @($AndroidTarget -split ',' | ForEach-Object { $abiDirs[$_.Trim()] })
        foreach ($abiDir in $abiDirs.Values) {
            if ($abiDir -notin $keepDirs) {
                $staleDir = Join-Path $ProjectRoot "src-tauri/target/$abiDir"
                if (Test-Path $staleDir) {
                    Remove-Item $staleDir -Recurse -Force
                    Write-Host "   Pruned stale target dir $abiDir" -ForegroundColor Yellow
                }
            }
        }
    }

    # Fingerprints Google Cloud must know about, one Android OAuth client each.
    $keytool = Join-Path $javaHome "bin\keytool.exe"
    $props = @{}
    Get-Content (Join-Path $ProjectRoot "src-tauri/gen/android/app/keystore.properties") | ForEach-Object {
        if ($_ -match '^([^=]+)=(.*)$') { $props[$matches[1].Trim()] = $matches[2].Trim() }
    }
    $releaseStore = [IO.Path]::GetFullPath((Join-Path (Join-Path $ProjectRoot "src-tauri/gen/android/app") $props['storeFile']))
    $debugSha1 = Get-KeystoreSha1 $keytool (Join-Path $env:USERPROFILE ".android\debug.keystore") "androiddebugkey" "android" "android"
    $releaseSha1 = Get-KeystoreSha1 $keytool $releaseStore $props['keyAlias'] $props['storePassword'] $props['keyPassword']
    Write-Host "   Android OAuth SHA-1s (register both in Google Cloud):" -ForegroundColor White
    Write-Host "     debug    $debugSha1" -ForegroundColor Green
    Write-Host "     release  $releaseSha1" -ForegroundColor Green
    Invoke-Step "Building Android APK/AAB" {
        # Single-ABI + single-format by default: plain `tauri android build`
        # compiles every ABI and produces both APK and AAB, which is the
        # dominant cost of this step (609-crate Rust build per ABI + R8 x2).
        $targetList = @($AndroidTarget -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
        $androidArgs = @("tauri", "android", "build", "--target") + $targetList
        $androidArgs += if ($Aab) { "--aab" } else { "--apk" }
        if ($NoMinify) { $env:TAURI_NO_MINIFY = "1" }
        try {
            Invoke-External "npx.cmd" $androidArgs
        } finally {
            Remove-Item "env:TAURI_NO_MINIFY" -ErrorAction SilentlyContinue
        }
    }
}

# ---- Step 7: Collect artifacts ----------------------------------------------

$artifacts = @()
if ($Tauri) {
    $desktopDir = Join-Path $ProjectRoot "src-tauri/target/release/bundle"
    if (Test-Path $desktopDir) {
        $artifacts += Get-ChildItem $desktopDir -Recurse -File -Include "*.msi","*.exe","*.nsis","*.dmg","*.AppImage","*.deb","*.app","*.sig" -ErrorAction SilentlyContinue
    }
}
if ($Android) {
    $androidDir = Join-Path $ProjectRoot "src-tauri/gen/android/app/build/outputs"
    if (Test-Path $androidDir) {
        $artifacts += Get-ChildItem $androidDir -Recurse -File -Include "*.apk","*.aab" -ErrorAction SilentlyContinue
    }
}

if ($artifacts.Count -gt 0) {
    Write-Section "Build artifacts"
    foreach ($a in $artifacts) {
        $rel = $a.FullName.Substring($ProjectRoot.Length + 1)
        Write-Host "  $rel  ($([math]::Round($a.Length / 1MB, 2)) MB)" -ForegroundColor White
    }
} elseif (($Tauri -or $Android) -and (-not $DryRun)) {
    Write-Host "  (no artifacts found)" -ForegroundColor DarkGray
}

# ---- Step 8: Git commit -----------------------------------------------------

if ($GitCommit -and (-not $DryRun)) {
    Invoke-Step "Creating git commit" {
        $staged = @(
            "package.json",
            "src-tauri/tauri.conf.json",
            "src-tauri/Cargo.toml",
            "Icon.png",
            "README.md"
        )
        Invoke-External "git.exe" (@("add") + $staged)
        Invoke-External "git.exe" @("commit", "-m", $CommitMessage)
    }
}

# ---- Step 9: Git push -------------------------------------------------------

if ($GitPush) {
    Invoke-Step "Pushing to origin" {
        Invoke-External "git.exe" @("push")
    }
}

# ---- Step 10: GitHub release ------------------------------------------------

$tag = "v$Version"
if (($Tauri -or $Android) -and $artifacts.Count -gt 0 -and (-not $DryRun)) {
    $hasGh = Get-Command "gh" -ErrorAction SilentlyContinue
    if ($hasGh) {
        Invoke-Step "Creating GitHub release $tag" {
            $ghArgs = @("release", "create", $tag) + $artifacts.FullName + @("--title", $CommitMessage, "--notes", $CommitMessage)
            if ($Draft) { $ghArgs += "--draft" }
            Invoke-External "gh.exe" $ghArgs
        }
    } else {
        Write-Host "  gh CLI not found - skipping GitHub release creation." -ForegroundColor DarkGray
        Write-Host "  Upload artifacts at: https://github.com/YOUR_USER/spoons-and-forks/releases/new?tag=$tag" -ForegroundColor DarkGray
    }
}

Write-Section "Done"
Write-Host "  v$Version" -ForegroundColor Green
