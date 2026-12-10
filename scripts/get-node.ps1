# Downloads a private copy of Node.js (latest v22 LTS) into .\runtime for the Wingwise launcher.
# The download is checked against the SHA-256 published by nodejs.org before it is used.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'runtime'
$base = 'https://nodejs.org/dist/latest-v22.x/'
$arch = switch ($env:PROCESSOR_ARCHITECTURE) { 'ARM64' { 'win-arm64' } 'x86' { 'win-x86' } default { 'win-x64' } }

$sums = (Invoke-WebRequest -UseBasicParsing ($base + 'SHASUMS256.txt')).Content
$line = ($sums -split "`n") | Where-Object { $_ -match "node-v[\d\.]+-$arch\.zip\s*$" } | Select-Object -First 1
if (-not $line) { throw "No Node.js download found for $arch" }
$parts = $line.Trim() -split '\s+'
$hash = $parts[0]; $file = $parts[1]

$zip = Join-Path $env:TEMP $file
Write-Host "  Downloading $file ..."
Invoke-WebRequest -UseBasicParsing ($base + $file) -OutFile $zip
$actual = (Get-FileHash $zip -Algorithm SHA256).Hash
if ($actual.ToLower() -ne $hash.ToLower()) { Remove-Item $zip -Force; throw 'Checksum mismatch: download rejected' }

$unz = Join-Path $env:TEMP 'wingwise-node'
if (Test-Path $unz) { Remove-Item $unz -Recurse -Force }
Expand-Archive $zip -DestinationPath $unz -Force
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item (Join-Path (Join-Path $unz ($file -replace '\.zip$', '')) 'node.exe') $dest -Force
Remove-Item $zip -Force
Remove-Item $unz -Recurse -Force
Write-Host "  Node.js is ready."
