$ErrorActionPreference = "Stop"
$BackendDir = Join-Path $PSScriptRoot "backend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Error "Virtual environment not found at $VenvPython. Run 'C:\...\Python312\python.exe -m venv backend\.venv' and install requirements first."
}

Set-Location $BackendDir
& $VenvPython -m uvicorn app.main:app --host 127.0.0.1 --port 8000
