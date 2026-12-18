# Run from PowerShell with the LMU installation directory as the first argument.
param(
    [Parameter(Mandatory = $true)][string]$GameFolder,
    [string]$Destination = (Join-Path (Get-Location) 'LMU-stock-archives')
)
$ErrorActionPreference = 'Stop'
$vehicles = Join-Path $GameFolder 'Installed\Vehicles'
if (!(Test-Path -LiteralPath $vehicles -PathType Container)) { throw "Missing $vehicles" }
$vehicles = (Get-Item -LiteralPath $vehicles).FullName
$Destination = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
foreach ($car in Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\liveries\remaining-folders.txt')) {
    if ($car -notmatch '^[A-Za-z0-9_.-]+$' -or $car.StartsWith('.')) { throw "Invalid folder $car" }
    $base = Join-Path $vehicles $car
    if (!(Test-Path -LiteralPath $base -PathType Container)) { Write-Warning "Missing $car"; continue }
    $files = @(Get-ChildItem -LiteralPath $base -File -Recurse | Where-Object { $_.Name -in @('car-upgrade.mas','car-upgrade-elms.mas') })
    if (!$files.Count) { Write-Warning "No upgrade archive in $car" }
    foreach ($file in $files) {
        $relative = $file.FullName.Substring($vehicles.Length + 1)
        $target = Join-Path $Destination $relative
        [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($target)) | Out-Null
        [System.IO.File]::Copy($file.FullName, $target, $false)
        Write-Output $relative
    }
}
