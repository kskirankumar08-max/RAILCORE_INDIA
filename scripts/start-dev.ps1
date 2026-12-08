[CmdletBinding()]
param(
    [int]$SmokeTestSeconds = 0
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$LogsDir = Join-Path $RepoRoot ".dev-logs"

if (-not (Test-Path $VenvPython)) {
    throw "Backend virtual environment missing ($VenvPython). Run .\scripts\setup.ps1 first."
}
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw "npm.cmd not found on PATH."
}
if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    throw "Frontend node_modules missing. Run .\scripts\setup.ps1 first."
}

New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null
$BackendOut = Join-Path $LogsDir "backend.out.log"
$BackendErr = Join-Path $LogsDir "backend.err.log"
$FrontendOut = Join-Path $LogsDir "frontend.out.log"
$FrontendErr = Join-Path $LogsDir "frontend.err.log"

$BackendProc = $null
$FrontendProc = $null

function Stop-DevProcessTree {
    param([System.Diagnostics.Process]$Proc, [string]$Label)
    if ($null -ne $Proc -and -not $Proc.HasExited) {
        Write-Host "[..] Stopping $Label (PID $($Proc.Id))..." -ForegroundColor Yellow
        & taskkill.exe /PID $Proc.Id /T /F 2>&1 | Out-Null
    }
}

try {
    Write-Host "=== Starting RAILCORE INDIA Development Servers ===" -ForegroundColor Cyan

    $BackendProc = Start-Process -FilePath $VenvPython `
        -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000") `
        -WorkingDirectory $BackendDir `
        -RedirectStandardOutput $BackendOut `
        -RedirectStandardError $BackendErr `
        -NoNewWindow -PassThru

    $FrontendProc = Start-Process -FilePath "cmd.exe" `
        -ArgumentList @("/c", "npm.cmd", "run", "dev", "--", "--host", "127.0.0.1", "--port", "5173") `
        -WorkingDirectory $FrontendDir `
        -RedirectStandardOutput $FrontendOut `
        -RedirectStandardError $FrontendErr `
        -NoNewWindow -PassThru

    $ReadyBackend = $false
    $ReadyFrontend = $false

    for ($i = 0; $i -lt 40; $i++) {
        if ($BackendProc.HasExited) {
            $errText = if (Test-Path $BackendErr) { Get-Content $BackendErr -Raw } else { "" }
            throw "Backend exited prematurely (code $($BackendProc.ExitCode)). $errText"
        }
        if ($FrontendProc.HasExited) {
            $errText = if (Test-Path $FrontendErr) { Get-Content $FrontendErr -Raw } else { "" }
            throw "Frontend exited prematurely (code $($FrontendProc.ExitCode)). $errText"
        }

        if (-not $ReadyBackend) {
            try {
                $r = Invoke-WebRequest -Uri "http://127.0.0.1:8000/api/v1/health" -UseBasicParsing -TimeoutSec 2
                if ($r.StatusCode -eq 200) { $ReadyBackend = $true }
            } catch {}
        }
        if (-not $ReadyFrontend) {
            try {
                $r = Invoke-WebRequest -Uri "http://127.0.0.1:5173/" -UseBasicParsing -TimeoutSec 2
                if ($r.StatusCode -eq 200) { $ReadyFrontend = $true }
            } catch {}
        }
        if ($ReadyBackend -and $ReadyFrontend) { break }
        Start-Sleep -Milliseconds 500
    }

    if (-not $ReadyBackend) { throw "Backend failed to respond on http://127.0.0.1:8000/api/v1/health within timeout." }
    if (-not $ReadyFrontend) { throw "Frontend failed to respond on http://127.0.0.1:5173/ within timeout." }

    Write-Host ""
    Write-Host "[READY] RAILCORE INDIA servers are running:" -ForegroundColor Green
    Write-Host "  Frontend:     http://localhost:5173" -ForegroundColor White
    Write-Host "  Backend API:  http://localhost:8000" -ForegroundColor White
    Write-Host "  Swagger Docs: http://localhost:8000/docs" -ForegroundColor White
    Write-Host ""

    if ($SmokeTestSeconds -gt 0) {
        $DocsRes = Invoke-WebRequest -Uri "http://127.0.0.1:8000/docs" -UseBasicParsing -TimeoutSec 5
        Write-Host "[SMOKE] Health HTTP 200, Frontend HTTP 200, Swagger /docs HTTP $($DocsRes.StatusCode)" -ForegroundColor Cyan
        Start-Sleep -Seconds $SmokeTestSeconds
    } else {
        Write-Host "Press Ctrl+C to stop both backend and frontend processes cleanly." -ForegroundColor Yellow
        while (-not $BackendProc.HasExited -and -not $FrontendProc.HasExited) {
            Start-Sleep -Milliseconds 500
        }
        if ($BackendProc.HasExited) { throw "Backend process stopped unexpectedly (exit $($BackendProc.ExitCode))." }
        if ($FrontendProc.HasExited) { throw "Frontend process stopped unexpectedly (exit $($FrontendProc.ExitCode))." }
    }
} finally {
    Stop-DevProcessTree -Proc $FrontendProc -Label "Vite Frontend"
    Stop-DevProcessTree -Proc $BackendProc -Label "FastAPI Backend"
    Write-Host "[OK] All dev servers stopped cleanly." -ForegroundColor Green
}
