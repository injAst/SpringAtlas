# Сборка портативного архива SpringAtlas-portable.zip для запуска с флешки
# Запуск: powershell -ExecutionPolicy Bypass -File .\scripts\build-portable.ps1

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root "src-tauri\target\release\spring-atlas.exe"

if (-not (Test-Path $exe)) {
    Write-Error "Не найден $exe. Сначала выполните 'npm.cmd run tauri build'."
}

$stage = Join-Path $root "src-tauri\target\release\bundle\portable\SpringAtlas-portable"
$zip = Join-Path $root "src-tauri\target\release\bundle\portable\SpringAtlas-portable.zip"

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
if (Test-Path $zip) { Remove-Item $zip -Force }
New-Item -ItemType Directory -Path $stage -Force | Out-Null

Copy-Item $exe (Join-Path $stage "SpringAtlas.exe")
Set-Content -Path (Join-Path $stage "portable.flag") -Value "SpringAtlas Portable Mode: данные хранятся в папке SpringAtlasData рядом с exe." -Encoding UTF8

if (Test-Path (Join-Path $root "data")) {
    Copy-Item (Join-Path $root "data") (Join-Path $stage "data") -Recurse
}
foreach ($doc in @("USER.md", "ADMIN.md")) {
    $src = Join-Path $root $doc
    if (Test-Path $src) { Copy-Item $src (Join-Path $stage $doc) }
}

Compress-Archive -Path "$stage\*" -DestinationPath $zip -Force
Write-Host "Портативный архив готов: $zip"
