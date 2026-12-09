$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $projectRoot ".env"
if (-not (Test-Path -LiteralPath $envFile)) {
  throw "Missing project .env file. Set ML_SERVICE_TOKEN there before starting the ML service."
}

$tokenLine = Get-Content -LiteralPath $envFile |
  Where-Object { $_ -match '^\s*(export\s+)?ML_SERVICE_TOKEN\s*=' } |
  Select-Object -Last 1
if (-not $tokenLine) {
  throw "ML_SERVICE_TOKEN is missing from the project .env file."
}

$token = ($tokenLine -split "=", 2)[1].Trim().Trim('"').Trim("'")
if (-not $token) {
  throw "ML_SERVICE_TOKEN is empty in the project .env file."
}

$env:ML_SERVICE_TOKEN = $token
$python = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $python)) {
  $python = (Get-Command python -ErrorAction Stop).Source
}

Push-Location $PSScriptRoot
try {
  & $python -m uvicorn main:app --host 127.0.0.1 --port 8000
  exit $LASTEXITCODE
}
finally {
  Pop-Location
}
