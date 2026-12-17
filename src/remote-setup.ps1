# Lets Spotlight AI on ONE other PC connect to this PC over SSH. Made by Spotlight AI; remote.js fills in the next three lines.
$key = '__KEY__'
$from = '__FROM__'
$addresses = @('__ADDRESSES__')
# There is no secret in this file: the key above only says who may come in, the matching private key stays on the other PC.

$ErrorActionPreference = 'Stop'
$dir = "$env:ProgramData\ssh"
$config = "$dir\sshd_config"
$adminKeys = "$dir\administrators_authorized_keys"
$note = 'HKLM:\SOFTWARE\Spotlight AI SSH'   # how things were before, for taking it all back; only administrators can write there
$tools = "$env:SystemRoot\System32\OpenSSH"
$rule = 'SpotlightAI-SSH'
$usual = 'OpenSSH-Server-In-TCP'     # the rule Windows makes itself, open to everybody
$block = "# Spotlight AI begin`r`nPasswordAuthentication no`r`nChallengeResponseAuthentication no`r`nPubkeyAuthentication yes`r`n# Spotlight AI end`r`n"

function Save-Text($path, $text) { [IO.File]::WriteAllText($path, $text) }   # UTF-8 without a mark in front, as sshd needs it
function Read-Text($path) { if (Test-Path -LiteralPath $path) { [IO.File]::ReadAllText($path) } else { '' } }
function Without-Block($text) { [regex]::Replace($text, '(?s)# Spotlight AI begin.*?# Spotlight AI end\r?\n', '') }
function Without-Key($text) { $blob = $key.Split(' ')[-2]; (@($text -split '\r?\n' | Where-Object { $_ -and -not $_.Contains($blob) }) | ForEach-Object { "$_`r`n" }) -join '' }
function Find-Rule($name) { Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue }

function Read-Note { $n = Get-ItemProperty -LiteralPath $note -ErrorAction SilentlyContinue; if ($n) { $n.before | ConvertFrom-Json } }
function Save-Note($before) {
    if (-not (Test-Path -LiteralPath $note)) { New-Item -Path $note | Out-Null }
    Set-ItemProperty -LiteralPath $note -Name before -Value ($before | ConvertTo-Json -Compress)
}
# A program of Windows: its answer, and no stop when it only warns about something
function Ask-Tool($tool, [string[]]$with) { $ErrorActionPreference = 'Continue'; & $tool @with 2>&1 | ForEach-Object { "$_" } }

function Protect-File($path, $sid) {
    $who = @('*S-1-5-32-544:F', '*S-1-5-18:F'); if ($sid) { $who += "*${sid}:F" }
    $out = Ask-Tool 'icacls.exe' (@($path, '/inheritance:r', '/grant:r') + $who)
    if ($LASTEXITCODE -ne 0) { throw "The key file could not be protected: $out" }
}
# sshd reads the keys of administrators from one shared file, those of everybody else from their own folder
function Find-Account($name) {
    $sid = (New-Object Security.Principal.NTAccount $name).Translate([Security.Principal.SecurityIdentifier]).Value
    $home_ = (Get-ItemProperty -LiteralPath "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$sid").ProfileImagePath
    $admin = $false
    try { $admin = @(Get-LocalGroupMember -SID S-1-5-32-544 | Where-Object { $_.SID.Value -eq $sid }).Count -gt 0 } catch { $admin = $null } # not known: the key goes to both places
    @{ sid = $sid; keys = "$home_\.ssh\authorized_keys"; admin = $admin }
}
function Add-Key($path, $sid) {
    $folder = Split-Path $path
    if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder | Out-Null }
    Save-Text $path ((Without-Key (Read-Text $path)) + "$key`r`n")
    Protect-File $path $sid
}

function Set-Up {
    $service = Get-Service -Name sshd -ErrorAction SilentlyContinue
    $before = Read-Note
    if (-not $before) {
        $open = Find-Rule $usual
        # ours: nobody used the SSH server here, so it can be closed to passwords and to everybody else
        $before = [pscustomobject]@{ ours = (-not $service -or $service.Status -ne 'Running'); start = $(if ($service) { [string]$service.StartType } else { 'Disabled' }); usual = [bool]($open -and [string]$open.Enabled -eq 'True') ; keys = @() }
    }
    $name = (Get-CimInstance Win32_ComputerSystem).UserName
    if (-not $name) { $name = "$env:USERDOMAIN\$env:USERNAME" }
    $typed = Read-Host "Windows account to sign in with (Enter for $name)"
    if ($typed) { $name = $typed }
    $account = Find-Account $name
    Save-Note $before # before the first change

    if (-not $service) {
        Write-Host 'Adding the SSH server of Windows. This can take a few minutes...'
        Add-WindowsCapability -Online -Name 'OpenSSH.Server~~~~0.0.1.0' | Out-Null
    }
    if ($before.ours) {
        # Closed before the server runs for the first time; that first start writes its settings and its own key
        if (Find-Rule $usual) { Disable-NetFirewallRule -Name $usual }
        if (-not (Test-Path -LiteralPath "$dir\ssh_host_ed25519_key.pub") -or -not (Test-Path -LiteralPath $config)) {
            Set-Service -Name sshd -StartupType Manual
            Start-Service -Name sshd
            for ($i = 0; $i -lt 20 -and -not (Test-Path -LiteralPath $config); $i++) { Start-Sleep -Milliseconds 500 }
        }
    }
    if ($before.ours) {
        $old = Read-Text $config
        Save-Text $config ($block + (Without-Block $old)) # sshd goes by the first time it reads a setting
        $out = Ask-Tool "$tools\sshd.exe" @('-t', '-f', $config)
        if ($LASTEXITCODE -ne 0) { Save-Text $config $old; throw "The SSH server did not accept the settings; they were put back. $out" }
    }

    $places = @()
    if ($account.admin -ne $false) { $places += $adminKeys }
    if ($account.admin -ne $true) { $places += $account.keys }
    $before.keys = @(@($before.keys) + $places | Where-Object { $_ } | Select-Object -Unique)
    Save-Note $before
    foreach ($path in $places) { Add-Key $path $(if ($path -ne $adminKeys) { $account.sid }) }

    $said = @(Ask-Tool "$tools\sshd.exe" @('-T', '-f', $config))
    $port = @($said | Where-Object { $_ -match '^port (\d+)$' } | ForEach-Object { $_.Split(' ')[1] })[0]; if (-not $port) { $port = '22' }
    if (Find-Rule $rule) { Remove-NetFirewallRule -Name $rule }
    New-NetFirewallRule -Name $rule -DisplayName "Spotlight AI: SSH from $from only" -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -RemoteAddress $addresses -Profile Any | Out-Null
    Set-Service -Name sshd -StartupType Automatic
    Restart-Service -Name sshd

    $mark = (& "$tools\ssh-keygen.exe" -l -f "$dir\ssh_host_ed25519_key.pub").Split(' ')[1]
    $user = $name.Split('\')[-1]
    $end = $(if ($port -ne '22') { ":$port" } else { '' })
    Write-Host ''
    Write-Host 'Ready. On the other PC, type this in Spotlight:' -ForegroundColor Green
    foreach ($ip in @(Near-Addresses)) { Write-Host "  /connect $user@$ip$end" -ForegroundColor White }
    Write-Host ''
    Write-Host 'Spotlight then shows a fingerprint. Go on only if it is exactly this one:'
    Write-Host "  $mark" -ForegroundColor White
    Write-Host ''
    if ($account.admin) { Write-Host 'Good to know: Windows keeps one key list for all administrators, so this key opens every administrator account of this PC.' }
    if (-not $before.ours) {
        Write-Host 'This PC already had an SSH server running. Its settings and its other firewall rules were left as they were.'
        if ($said -contains 'passwordauthentication yes') { Write-Host 'It also accepts passwords, from wherever its other firewall rules allow.' -ForegroundColor Yellow }
    }
}

# The addresses of this PC that the other one most likely reaches: those in the same network, else all
function Near-Addresses {
    $number = { param($ip) $b = ([Net.IPAddress]$ip).GetAddressBytes(); [Array]::Reverse($b); [BitConverter]::ToUInt32($b, 0) }
    $own = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127|169\.254)\.' })
    $near = @($own | Where-Object {
        $size = [math]::Pow(2, 32 - $_.PrefixLength); $net = [math]::Floor((& $number $_.IPAddress) / $size)
        @($addresses | Where-Object { [math]::Floor((& $number $_) / $size) -eq $net }).Count
    })
    @($(if ($near.Count) { $near } else { $own }) | ForEach-Object { $_.IPAddress })
}

function Take-Back {
    $before = Read-Note
    if (-not $before) { Write-Host 'There is nothing to take back: this was not set up here.'; return }
    foreach ($path in @($before.keys)) { if ($path -and (Test-Path -LiteralPath $path)) { Save-Text $path (Without-Key (Read-Text $path)) } }
    if (Find-Rule $rule) { Remove-NetFirewallRule -Name $rule }
    if ($before.ours) {
        if (Get-Service -Name sshd -ErrorAction SilentlyContinue) { Stop-Service -Name sshd -Force; Set-Service -Name sshd -StartupType $before.start }
        if (Test-Path -LiteralPath $config) { Save-Text $config (Without-Block (Read-Text $config)) }
        if ($before.usual -and (Find-Rule $usual)) { Enable-NetFirewallRule -Name $usual }
    }
    Remove-Item -LiteralPath $note -Recurse
    Write-Host 'Taken back. The other PC can no longer connect.' -ForegroundColor Green
    if ($before.ours) { Write-Host 'The SSH server is stopped. To remove it as well: Settings > System > Optional features > OpenSSH Server.' }
}

Write-Host ''
Write-Host "Spotlight AI: let $from connect to this PC" -ForegroundColor Cyan
Write-Host ''
Write-Host 'This turns on the SSH server of Windows and lets in one key, the one of that PC.'
Write-Host "The firewall opens for its addresses only: $($addresses -join ', ')"
Write-Host 'Whoever has that key can do here whatever your account can. Go on only if you made this file yourself.'
Write-Host ''
try {
    $answer = Read-Host 'Type YES to set it up, or REMOVE to take it back'
    if ($answer -eq 'yes') { Set-Up } elseif ($answer -eq 'remove') { Take-Back } else { Write-Host 'Nothing was changed.' }
} catch {
    Write-Host ''
    Write-Host "This did not work: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Run the file again with REMOVE to take back what was done.'
}
Write-Host ''
Read-Host 'Press Enter to close' | Out-Null
