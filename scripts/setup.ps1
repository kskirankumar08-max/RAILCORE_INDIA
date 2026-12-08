[CmdletBinding()]
param(
    [switch]$SkipPipInstall,
    [switch]$SkipNpmInstall
)

$ErrorActionPreference = 'Stop'

Write-Host "=== RAILCORE INDIA - Windows Setup ===" -ForegroundColor Cyan

if ($env:OS -ne 'Windows_NT') {
    throw "This setup script is intended for Windows PowerShell."
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"
$VenvDir = Join-Path $BackendDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"

# 1. Verify Python
$PythonSystem = $null
$PythonVersion = $null
$PrevPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
    if (Get-Command python -ErrorAction SilentlyContinue) {
        $PythonVersion = (& python --version 2>$null | Out-String).Trim()
        if ($LASTEXITCODE -eq 0 -and $PythonVersion) { $PythonSystem = "python" }
    }
    if (-not $PythonSystem -and (Get-Command py -ErrorAction SilentlyContinue)) {
        $PythonVersion = (& py -3 --version 2>$null | Out-String).Trim()
        if ($LASTEXITCODE -eq 0 -and $PythonVersion) { $PythonSystem = "py" }
    }
} finally {
    $ErrorActionPreference = $PrevPref
}
if (-not $PythonSystem) {
    throw "Python 3.11+ was not found on PATH. Install Python and retry."
}
Write-Host "[OK] Python detected: $PythonVersion" -ForegroundColor Green

# 2. Verify Node.js & npm.cmd
$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
    throw "Node.js was not found on PATH. Install Node.js LTS and retry."
}
$NodeVersion = & node --version
$NpmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $NpmCmd) {
    throw "npm.cmd was not found on PATH."
}
$NpmVersion = & npm.cmd --version
Write-Host "[OK] Node.js $NodeVersion / npm.cmd $NpmVersion detected" -ForegroundColor Green

# 3. Create or reuse backend virtual environment
if (-not (Test-Path $VenvPython)) {
    Write-Host "[..] Creating Python virtual environment at $VenvDir" -ForegroundColor Yellow
    if ($PythonSystem -eq "py") {
        & py -3 -m venv $VenvDir
    } else {
        & python -m venv $VenvDir
    }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $VenvPython)) {
        throw "Failed to create Python virtual environment."
    }
    Write-Host "[OK] Created virtual environment" -ForegroundColor Green
} else {
    Write-Host "[OK] Existing virtual environment found at $VenvDir" -ForegroundColor Green
}

# 4. Install backend dependencies
if (-not $SkipPipInstall) {
    Write-Host "[..] Installing backend requirements from requirements.txt" -ForegroundColor Yellow
    Push-Location $BackendDir
    try {
        & $VenvPython -m pip install -r requirements.txt
        if ($LASTEXITCODE -ne 0) {
            throw "pip install failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
    Write-Host "[OK] Backend dependencies installed" -ForegroundColor Green
} else {
    Write-Host "[SKIP] Backend pip install skipped (-SkipPipInstall)" -ForegroundColor DarkGray
}

# 5. Initialize SQLite database safely (idempotent)
Write-Host '[INFO] Initializing SQLite database schema' -ForegroundColor Yellow
Push-Location $BackendDir
try {
    & $VenvPython -c 'from app.core.config import settings; from app.db.database import init_db; init_db(settings.sqlite_db_path); print(settings.sqlite_db_path)'
    if ($LASTEXITCODE -ne 0) {
        throw "SQLite database initialization failed."
    }
} finally {
    Pop-Location
}
Write-Host "[OK] SQLite schema verified" -ForegroundColor Green

# 6. Install frontend dependencies via npm.cmd
if (-not $SkipNpmInstall) {
    Write-Host "[..] Installing frontend npm packages via npm.cmd" -ForegroundColor Yellow
    Push-Location $FrontendDir
    try {
        & npm.cmd install
        if ($LASTEXITCODE -ne 0) {
            throw "npm.cmd install failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
    Write-Host "[OK] Frontend dependencies ready" -ForegroundColor Green
} else {
    Write-Host "[SKIP] Frontend npm.cmd install skipped (-SkipNpmInstall)" -ForegroundColor DarkGray
}

Write-Host ""
Write-Host "Setup complete! Start development servers with:" -ForegroundColor Green
Write-Host '  .\scripts\start-dev.ps1' -ForegroundColor White
