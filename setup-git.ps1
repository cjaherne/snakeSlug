# Setup and push snakeSlug to GitHub
# Run: .\setup-git.ps1
# Or: powershell -ExecutionPolicy Bypass -File setup-git.ps1

$ErrorActionPreference = "Stop"
$repoPath = $PSScriptRoot

# Find git
$gitPaths = @(
    "C:\Program Files\Git\cmd\git.exe",
    "C:\Program Files (x86)\Git\cmd\git.exe",
    "git"
)
$git = $null
foreach ($p in $gitPaths) {
    if (Get-Command $p -ErrorAction SilentlyContinue) {
        $git = $p
        break
    }
    if (Test-Path $p) {
        $git = $p
        break
    }
}

if (-not $git) {
    Write-Host "Git not found. Install from: https://git-scm.com/download/win" -ForegroundColor Red
    Write-Host "Then run this script again." -ForegroundColor Yellow
    exit 1
}

Write-Host "Using Git: $git" -ForegroundColor Green
Set-Location $repoPath

# Init, add, commit
& $git init
& $git add .
& $git commit -m "Initial commit: Slug of Life game" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Nothing to commit (maybe already committed)" -ForegroundColor Yellow
}
& $git branch -M main

Write-Host ""
Write-Host "Done! Next steps:" -ForegroundColor Cyan
Write-Host "1. Create a new repo at https://github.com/new (name: snakeSlug, leave empty)"
Write-Host "2. Run: git remote add origin https://github.com/YOUR_USERNAME/snakeSlug.git"
Write-Host "3. Run: git push -u origin main"
Write-Host ""
Write-Host "Replace YOUR_USERNAME with your GitHub username." -ForegroundColor Yellow
