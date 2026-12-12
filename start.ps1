$ErrorActionPreference = "Stop"
Write-Host "Starting CodeRAG Studio Backend (http://127.0.0.1:8000) and Frontend (http://localhost:5173)..." -ForegroundColor Cyan

Start-Process powershell -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-File", "`"$PSScriptRoot\start-backend.ps1`""
Start-Process powershell -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-File", "`"$PSScriptRoot\start-frontend.ps1`""

Write-Host "Launched both servers in separate PowerShell windows. Open http://localhost:5173 in your browser." -ForegroundColor Green
