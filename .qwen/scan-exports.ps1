$ErrorActionPreference = 'SilentlyContinue'
$files = Get-ChildItem -Path "$PSScriptRoot\..\public_html\server" -Recurse -Filter *.js | Select-Object -ExpandProperty FullName
$code = ($files | ForEach-Object { Get-Content $_ -Raw }) -join "`n"

$exports = @{}
foreach ($lib in 'store','finance','auth','uploads','utils','security','db') {
  $src = Get-Content "$PSScriptRoot\..\public_html\server\lib\$lib.js" -Raw
  if (-not $src) { "$lib : FILE NOT FOUND"; continue }
  $m = [regex]::Matches($src, 'module\.exports\s*=\s*\{([^}]*)\}')
  $names = @()
  foreach ($mm in $m) { $names += ($mm.Groups[1].Value -split ',' | ForEach-Object { ($_ -split ':')[0].Trim() } | Where-Object { $_ }) }
  $exports[$lib] = $names
}

foreach ($lib in $exports.Keys) {
  $used = [regex]::Matches($code, "\b$lib\.([A-Za-z_][A-Za-z0-9_]*)") | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
  $missing = @()
  foreach ($u in $used) { if ($exports[$lib] -notcontains $u) { $missing += $u } }
  if ($missing.Count) { "$lib MISSING EXPORTS: " + ($missing -join ', ') } else { "$lib : all " + $used.Count + " used names exported" }
}
