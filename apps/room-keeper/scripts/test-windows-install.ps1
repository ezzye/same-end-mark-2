# Run in a regular interactive Windows desktop session. The fixture only serves loopback HTTP.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$Installer,
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$InstallerSha256,
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$UninstallerSha256,
  [string]$Fixture = (Join-Path $PSScriptRoot 'smoke-page.mjs'),
  [string]$Receipt = (Join-Path $PSScriptRoot ('keeper-windows-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.json'))
)
$ErrorActionPreference = 'Stop'
$expected = $InstallerSha256.ToLowerInvariant()
if ($expected -eq '0cb8680c233259099276589b15b8657fb8ea5f068b7865c4f000529615d0b9f9') { throw 'This private installer was withdrawn after an embedded uninstaller integrity failure.' }
if ($env:OS -ne 'Windows_NT') { throw 'Run this test on Windows.' }
if (!(Test-Path -LiteralPath $Fixture)) { $Fixture = Join-Path $PSScriptRoot '../checks/smoke-page.mjs' }
$Installer = (Resolve-Path -LiteralPath $Installer).Path
$Fixture = (Resolve-Path -LiteralPath $Fixture).Path
$Receipt = [IO.Path]::GetFullPath($Receipt)
if (Test-Path -LiteralPath $Receipt) { throw 'The receipt already exists. Choose a new output filename.' }
if ((Get-FileHash -LiteralPath $Installer -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) { throw 'Installer hash differs from the tested private build.' }

# NSIS handles upgrades automatically; protect any regular installation and its shortcuts.
$uninstallKeys = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')
if (@(Get-ItemProperty -Path $uninstallKeys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Same End*' }).Count) {
  throw 'A normal Same End installation exists. Run the verification in a separate Windows test account.'
}
foreach ($dir in @([Environment]::GetFolderPath('DesktopDirectory'),[Environment]::GetFolderPath('Programs'))) {
  if ($dir -and (Test-Path -LiteralPath (Join-Path $dir 'Same End.lnk'))) { throw 'A normal Same End shortcut exists. Use a separate Windows test account.' }
}
function Read-LoginSetting {
  $key=Get-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue
  if (!$key) { return '' }
  return (@($key.GetValueNames() | Where-Object { $_ -match 'same.?end' } | Sort-Object | ForEach-Object { $_ + '=' + $key.GetValue($_) }) -join '|')
}
$beforeLogin = Read-LoginSetting
$root = Join-Path ([IO.Path]::GetTempPath()) ('keeper-smoke-' + [guid]::NewGuid().ToString('N'))
$install = Join-Path $root 'installation'
$profile = Join-Path $root 'profile'
New-Item -ItemType Directory -Path $profile -Force | Out-Null
$server = $null; $process = $null; $failure = $null; $installed = $false
$oldUrl = [Environment]::GetEnvironmentVariable('SAME_END_URL','Process')
$result = [ordered]@{ passed=$false; os=[Environment]::OSVersion.VersionString; installedPackageSha256=$expected; installed=$false; first=$null; second=$null; third=$null; loginItemChanged=$null; cleanup=$false }
function Invoke-InstallTool([string]$path,[string]$arguments) {
  $p=Start-Process -FilePath $path -ArgumentList $arguments -PassThru
  if (!$p.WaitForExit(90000)) { throw 'Installer did not finish before timeout.' }
  if ($p.ExitCode -ne 0) { throw ('Installer returned ' + $p.ExitCode) }
}
function Send-Fixture([Net.Sockets.TcpClient]$client,[hashtable]$files) {
  try {
    $client.ReceiveTimeout=1500; $client.SendTimeout=1500
    $stream=$client.GetStream()
    $reader=New-Object IO.StreamReader($stream,[Text.Encoding]::ASCII,$false,4096,$true)
    $request=$reader.ReadLine(); if (!$request) { return }
    while ($reader.ReadLine()) {}
    $route=($request -split ' ')[1]
    $body=$files[$route]; $status='200 OK'
    if ($null -eq $body) { $status='404 Not Found'; $body=[byte[]]@() }
    $mime=if ($route -eq '/') {'text/html'} else {'text/javascript'}
    $header=[Text.Encoding]::ASCII.GetBytes("HTTP/1.1 $status`r`nContent-Type: $mime`r`nCache-Control: no-store`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n")
    $stream.Write($header,0,$header.Length); $stream.Write($body,0,$body.Length); $stream.Flush()
  } catch [IO.IOException] {
    # Chromium may close a speculative connection before sending a request.
  } finally { $client.Dispose() }
}
try {
  $file=Join-Path $install 'Same End.exe'
  Invoke-InstallTool $Installer ('/S /currentuser /D=' + $install)
  if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw 'The installer did not create the expected temporary app.' }
  $installed=$true; $result.installed=$true
  $files=@{
    '/'=[Text.Encoding]::UTF8.GetBytes('<!doctype html><title>Keeper smoke</title><script type="module" src="/smoke.mjs"></script>')
    '/smoke.mjs'=[IO.File]::ReadAllBytes($Fixture)
    '/authority.mjs'=[IO.File]::ReadAllBytes((Join-Path $install 'resources/page-manifest.mjs'))
  }
  $server=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0); $server.Start()
  $env:SAME_END_URL='http://127.0.0.1:'+$server.LocalEndpoint.Port+'/'
  $visit = 0
  foreach ($round in @('first','second','third')) {
    $visit++
    $output=Join-Path $root ($round+'.json')
    $arguments='"--smoke='+$output+'" "--user-data-dir='+$profile+'"'
    $process=Start-Process -FilePath $file -ArgumentList $arguments -PassThru
    $deadline=[DateTime]::UtcNow.AddSeconds(55)
    while (!$process.HasExited) {
      if ([DateTime]::UtcNow -ge $deadline) { throw ('Native '+$round+' start timed out.') }
      if ($server.Pending()) { Send-Fixture ($server.AcceptTcpClient()) $files } else { Start-Sleep -Milliseconds 20 }
    }
    if ($process.ExitCode -ne 0) { throw ('Keeper returned '+$process.ExitCode) }
    $read=Get-Content -LiteralPath $output -Raw | ConvertFrom-Json
    if (!$read.loaded -or $read.title -ne 'Keeper smoke' -or $read.node -ne 'undefined' -or $read.rtc -ne 'function' -or
        !$read.proof.pageVerified -or !$read.proof.contentVerified -or !$read.proof.assetVerified -or
        $read.visits -ne $visit -or
        ($round -ne 'third' -and $read.proof.reopened -ne ($round -eq 'second')) -or
        ($round -eq 'third' -and !$read.proof.purgePersisted)) {
      throw ('Failed to verify the signed page, post and asset in the '+$round+' process.')
    }
    $result[$round]=[ordered]@{reopened=$read.proof.reopened;pageVerified=$true;postVerified=$true;assetVerified=$true;visits=$read.visits;purgePersisted=$read.proof.purgePersisted}
  }
} catch { $failure=$_.Exception.Message }
finally {
  if ($server) { $server.Stop() }
  if ($process -and !$process.HasExited) { $process.Kill(); $process.WaitForExit() }
  [Environment]::SetEnvironmentVariable('SAME_END_URL',$oldUrl,'Process')
  try {
    # /S leaves login settings alone; _?= waits for the uninstaller in its installed directory.
    if ($installed -or (Test-Path -LiteralPath $install)) {
      $uninstaller=Get-ChildItem -LiteralPath $install -Filter 'Uninstall*.exe' | Select-Object -First 1
      if (!$uninstaller) { throw 'The temporary installation lacks its uninstaller.' }
      if ((Get-FileHash -LiteralPath $uninstaller.FullName -Algorithm SHA256).Hash -ne $UninstallerSha256) { throw 'Installed uninstaller differs from the verified package member. Keep the test directory for diagnosis.' }
      Invoke-InstallTool $uninstaller.FullName ('/S /currentuser _?='+$install)
    }
    $result.loginItemChanged=((Read-LoginSetting) -ne $beforeLogin)
    if ($result.loginItemChanged) { throw 'The Same End start-at-login settings changed.' }
    Remove-Item -LiteralPath $root -Recurse -Force
    $result.cleanup=!(Test-Path -LiteralPath $root)
  } catch { $failure=(@($failure,$_.Exception.Message) | Where-Object { $_ }) -join ' ' }
  $result.passed=(!$failure -and $result.cleanup -and $null -ne $result.third)
  $result.endedAt=[DateTime]::UtcNow.ToString('o')
  if ($failure) { $result.failure=[string]$failure }
  [IO.File]::WriteAllText($Receipt,($result | ConvertTo-Json -Depth 5))
}
Write-Output ('Verification receipt: '+$Receipt)
if (!$result.passed) { throw $failure }
