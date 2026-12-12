$ErrorActionPreference = "Stop"
$FrontendDir = Join-Path $PSScriptRoot "frontend"
Set-Location $FrontendDir
npm run dev
