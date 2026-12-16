# Builds imagio-vm.tar.gz: only the files the VM needs to build and run Imagio.
# No git history and no developer files (AGENTS.md, CLAUDE.md, .claude, .github, vercel.json,
# tests, lint and editor settings, old SQL scripts, the developer README).
#
# Run it in Windows PowerShell. It needs git (https://git-scm.com/download/win).
#
#   powershell -ExecutionPolicy Bypass -File make-vm-bundle.ps1
#   powershell -ExecutionPolicy Bypass -File make-vm-bundle.ps1 -Branch main -Out C:\temp\imagio-vm.tar.gz
#
# By default it makes a fresh shallow copy of the GitHub repo in a temp folder (git may ask
# you to sign in to GitHub), packs the bundle from it and deletes the temp folder.
# Pass -Repo C:\path\to\your\checkout to pack from a local copy instead (committed files only).

param(
  [string]$Branch = "main",
  [string]$Repo = "",
  [string]$Out = (Join-Path (Get-Location) "imagio-vm.tar.gz"),
  [string]$Url = "https://github.com/MaheshVullingala/AI-Section-generator.git"
)

# Native git commands report failure through $LASTEXITCODE, checked below.
$ErrorActionPreference = "Continue"

# What goes in. Everything else in the repo stays out.
$include = @(
  "Dockerfile",
  ".dockerignore",
  "package.json",
  "package-lock.json",
  "next.config.ts",
  "tsconfig.json",
  "src",
  "public",
  "docs",
  "supabase/migrations",
  "deploy/vm"
)
# Left out even inside the folders above.
$exclude = @(
  ":(exclude,glob)**/*.test.ts",
  ":(exclude,glob)**/*.test.tsx",
  ":(exclude,glob)**/CLAUDE.md",
  ":(exclude,glob)**/AGENTS.md",
  ":(exclude,glob)**/.claude/**",
  ":(exclude)deploy/vm/make-vm-bundle.ps1"
)

# A relative -Out means relative to where you ran the script, not the temp copy.
$Out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out)

$temp = $null
if (-not $Repo) {
  $temp = Join-Path ([System.IO.Path]::GetTempPath()) ("imagio-src-" + [guid]::NewGuid().ToString("N"))
  Write-Host "Copying branch $Branch from GitHub..."
  git clone --quiet --depth 1 --branch $Branch $Url $temp
  if ($LASTEXITCODE -ne 0) { throw "git clone failed." }
  $Repo = $temp
}

try {
  # Keep only the include paths that exist on this branch (public/ may not).
  $ref = $Branch
  if ($temp) { $ref = "HEAD" }
  $paths = @()
  foreach ($p in $include) {
    $found = git -C $Repo ls-tree --name-only $ref -- $p
    if ($found) { $paths += $p }
  }

  Write-Host "Packing $Out ..."
  git -C $Repo archive --format=tar.gz --prefix=app/ -o $Out $ref -- @paths @exclude
  if ($LASTEXITCODE -ne 0) { throw "git archive failed." }

  $commit = (git -C $Repo rev-parse --short $ref).Trim()
  Write-Host "Done: $Out (commit $commit)."
  Write-Host "Copy it to the VM, for example:"
  Write-Host "  scp `"$Out`" you@your-vm:/tmp/"
}
finally {
  if ($temp -and (Test-Path $temp)) { Remove-Item -Recurse -Force $temp }
}
