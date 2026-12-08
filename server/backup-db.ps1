param(
    [string]$SourceDb = (Join-Path $PSScriptRoot 'data\cabinet.db'),
    [string]$BackupDir = (Join-Path $PSScriptRoot 'data\backups'),
    [int]$KeepLast = 14
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path $SourceDb)) {
    throw "Файл базы данных не найден: $SourceDb"
}

if (-not (Test-Path $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
}

$py = Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'
if (-not (Test-Path $py)) {
    $cmd = Get-Command python -ErrorAction SilentlyContinue
    if ($cmd) {
        $py = $cmd.Source
    } else {
        throw 'Python 3 не найден для выполнения безопасного SQLite-бэкапа.'
    }
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$destPath = Join-Path $BackupDir "cabinet-backup-$stamp.db"

# Use SQLite online backup API so WAL transactions stay consistent
& $py -B -c "import sqlite3, sys; src = sqlite3.connect(sys.argv[1]); dst = sqlite3.connect(sys.argv[2]); src.backup(dst); dst.close(); src.close()" $SourceDb $destPath
if ($LASTEXITCODE -ne 0) {
    throw "Ошибка создания резервной копии (код $LASTEXITCODE)."
}

$backups = Get-ChildItem -Path $BackupDir -Filter 'cabinet-backup-*.db' | Sort-Object LastWriteTime -Descending
if ($backups.Count -gt $KeepLast) {
    $backups | Select-Object -Skip $KeepLast | Remove-Item -Force
}

$sizeKb = [math]::Round((Get-Item $destPath).Length / 1KB, 1)
Write-Output "Резервная копия создана: $destPath ($sizeKb КБ)"
