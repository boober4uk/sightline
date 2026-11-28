param(
    [switch]$SkipExecutableMetadata,
    [switch]$Publish
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
if ($nodeCommand) {
    $nodeDir = Split-Path -Parent $nodeCommand.Source
} else {
    $candidate = Join-Path $env:USERPROFILE 'Downloads\node-v26.12.1-win-x64\node-v26.12.1-win-x64'
    if (-not (Test-Path (Join-Path $candidate 'node.exe'))) {
        throw 'Node.js не найден. Установите Node.js 18+ или добавьте его в PATH.'
    }
    $nodeDir = $candidate
    $env:Path = "$nodeDir;$env:Path"
}

$npm = Join-Path $nodeDir 'npm.cmd'
if (-not (Test-Path $npm)) {
    throw "Не найден npm.cmd в $nodeDir."
}

Set-Location $root
if (-not (Test-Path (Join-Path $root 'node_modules\electron-builder\cli.js'))) {
    & $npm install
    if ($LASTEXITCODE -ne 0) { throw 'Не удалось установить зависимости проекта.' }
}

$package = Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$provider = $package.build.publish[0].provider
if ($provider -ne 'github' -or -not $package.build.publish[0].owner -or -not $package.build.publish[0].repo) {
    throw 'В package.json не настроены provider, owner и repo для публикации GitHub Releases.'
}
if ($Publish -and -not $env:GH_TOKEN) {
    throw 'Для публикации нужен GH_TOKEN. Выполните gh auth login, затем задайте $env:GH_TOKEN = (gh auth token).'
}

if ($Publish -and $SkipExecutableMetadata) {
    & $npm run publish:win -- --config.win.signAndEditExecutable=false
} elseif ($Publish) {
    & $npm run publish:win
} elseif ($SkipExecutableMetadata) {
    & $npm run dist:win -- --config.win.signAndEditExecutable=false
} else {
    & $npm run dist:win
}
if ($LASTEXITCODE -ne 0) { throw 'Сборка установщика завершилась с ошибкой.' }

Write-Host "Установщик создан в: $(Join-Path $root 'dist')"
