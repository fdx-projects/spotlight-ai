# What Windows says about its own protection, for the security check of Spotlight AI.
# READ ONLY: nothing here may change a setting, a file or a program (a test looks for commands that could).
# Needs no administrator rights; what Windows keeps back without them comes out as a part that could not be read.
# The answer is one line of JSON per part, written as soon as the part is done, so that a slow part costs only itself.
# What any of it means is decided in security.js.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

function Part([string]$name, [scriptblock]$read) {
    try { $line = ConvertTo-Json -InputObject @{ part = $name; ok = $true; value = (& $read) } -Depth 6 -Compress }
    catch { $line = ConvertTo-Json -InputObject @{ part = $name; ok = $false; error = [string]$_.Exception.Message } -Compress }
    [Console]::Out.WriteLine($line)
}
# One value of the registry, or $null when it is not there
function Value([string]$key, [string]$name) {
    $item = Get-Item -LiteralPath $key -ErrorAction SilentlyContinue
    if ($item) { $item.GetValue($name) }
}

Part 'windows' {
    $os = Get-CimInstance Win32_OperatingSystem
    @{ name = $os.Caption; build = [int]$os.BuildNumber; battery = [bool](Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue) }
}

Part 'protection' {
    $list = { param($class) @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName $class | ForEach-Object { @{ name = $_.displayName; state = [int]$_.productState } }) }
    @{ antivirus = @(& $list 'AntiVirusProduct'); firewall = @(& $list 'FirewallProduct') }
}

Part 'defender' {
    $mp = Get-MpComputerStatus
    @{ mode = [string]$mp.AMRunningMode; realtime = [bool]$mp.RealTimeProtectionEnabled; tamper = [bool]$mp.IsTamperProtected; age = [long]$mp.AntivirusSignatureAge }
}

Part 'firewall' {
    $policy = New-Object -ComObject HNetCfg.FwPolicy2
    $profiles = foreach ($p in @(1, 'Domain'), @(2, 'Private'), @(4, 'Public')) {
        @{ name = $p[1]; on = [bool]$policy.FirewallEnabled($p[0]); blocks = ($policy.DefaultInboundAction($p[0]) -eq 0); current = [bool]($policy.CurrentProfileTypes -band $p[0]) }
    }
    $root = 'HKLM:\SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy'
    $rules = foreach ($key in "$root\FirewallRules", 'HKLM:\SOFTWARE\Policies\Microsoft\WindowsFirewall\FirewallRules') {
        $item = Get-Item -LiteralPath $key -ErrorAction SilentlyContinue
        if ($item) { foreach ($n in $item.GetValueNames()) { $v = [string]$item.GetValue($n); if ($v -match '\|Dir=In\|' -and $v -match '\|Active=TRUE\|') { $v } } }
    }
    @{ profiles = @($profiles); rules = @($rules); windir = $env:windir; programs = $env:ProgramFiles; programs86 = ${env:ProgramFiles(x86)}; drive = $env:SystemDrive }
}

Part 'listening' {
    $procs = @{}; Get-CimInstance Win32_Process | ForEach-Object { $procs[[int]$_.ProcessId] = $_ }
    $services = @{}
    Get-CimInstance Win32_Service -Filter 'ProcessId > 0' | ForEach-Object { $id = [int]$_.ProcessId; $services[$id] = @($services[$id]) + $_.Name | Where-Object { $_ } }
    $found = Get-NetTCPConnection -State Listen | ForEach-Object {
        $id = [int]$_.OwningProcess
        @{ address = $_.LocalAddress; port = [int]$_.LocalPort; name = [string]$procs[$id].Name; path = [string]$procs[$id].ExecutablePath; services = @($services[$id] | Where-Object { $_ }) }
    }
    @{ items = @($found) }
}

Part 'remote' {
    $ts = 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server'
    $running = @(Get-Service -Name WinRM, RemoteRegistry, sshd, TlntSvr, LanmanServer -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Running' } | ForEach-Object { $_.Name })
    $starts = @(Get-Service -Name $running -ErrorAction SilentlyContinue | ForEach-Object { @{ name = $_.Name; start = [string]$_.StartType } })
    @{ starts = $starts; desktop = ((Value $ts 'fDenyTSConnections') -eq 0); desktopNla = ((Value "$ts\WinStations\RDP-Tcp" 'UserAuthentication') -ne 0); running = $running }
}

Part 'shares' {
    $server = Get-Service -Name LanmanServer -ErrorAction SilentlyContinue
    $items = @()
    if ($server -and $server.Status -eq 'Running') { $items = @(Get-SmbShare | Where-Object { -not $_.Special -and $_.Name -ne 'print$' } | ForEach-Object { @{ name = $_.Name; path = [string]$_.Path } }) }
    @{ items = $items; smb1 = ((Test-Path 'HKLM:\SYSTEM\CurrentControlSet\Services\mrxsmb10') -or ((Value 'HKLM:\SYSTEM\CurrentControlSet\Services\LanmanServer\Parameters' 'SMB1') -eq 1)) }
}

Part 'accounts' {
    $users = @(Get-LocalUser | ForEach-Object { @{ name = $_.Name; on = [bool]$_.Enabled; rid = [int]($_.SID.Value -split '-')[-1] } })
    $admins = @(Get-LocalGroupMember -SID S-1-5-32-544 | ForEach-Object { $_.Name })
    $logon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
    # only whether a password is written down there, never the password
    $item = Get-Item -LiteralPath $logon
    @{ users = $users; admins = $admins; autologon = ([string](Value $logon 'AutoAdminLogon') -eq '1'); writtenPassword = ($item.GetValueNames() -contains 'DefaultPassword') }
}

Part 'system' {
    $policies = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
    $proxy = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
    @{
        uac = (Value $policies 'EnableLUA') -ne 0
        uacAsks = (Value $policies 'ConsentPromptBehaviorAdmin') -ne 0
        smartscreen = ([string](Value 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer' 'SmartScreenEnabled') -ne 'Off') -and ((Value 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\System' 'EnableSmartScreen') -ne 0)
        secureboot = Value 'HKLM:\SYSTEM\CurrentControlSet\Control\SecureBoot\State' 'UEFISecureBootEnabled'
        proxy = $(if ((Value $proxy 'ProxyEnable') -eq 1) { [string](Value $proxy 'ProxyServer') } else { '' })
        proxyScript = [string](Value $proxy 'AutoConfigURL')
    }
}

Part 'encryption' {
    $drive = (New-Object -ComObject Shell.Application).NameSpace($env:SystemDrive).Self
    @{ state = $drive.ExtendedProperty('System.Volume.BitLockerProtection') }
}

Part 'memory' {
    $guard = Get-CimInstance -Namespace root/Microsoft/Windows/DeviceGuard -ClassName Win32_DeviceGuard
    @{ integrity = (@($guard.SecurityServicesRunning) -contains 2) }
}

Part 'startup' {
    # Windows notes here what was switched off in Task Manager: an odd first byte means off
    $off = { param($where, $name) foreach ($hive in 'HKCU:', 'HKLM:') { $b = Value "$hive\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\$where" $name; if ($b -and ($b[0] -band 1)) { return $true } }; $false }
    $entries = @()
    foreach ($r in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Run', 'Run'), @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run', 'Run'), @('HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run', 'Run32')) {
        $item = Get-Item -LiteralPath $r[0] -ErrorAction SilentlyContinue
        if ($item) { foreach ($n in $item.GetValueNames()) { if ($n -and -not (& $off $r[1] $n)) { $entries += @{ name = $n; command = [string]$item.GetValue($n); from = 'sign-in'; hive = $r[0].Substring(0, 4); where = $r[1]; value = $n } } } }
    }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($folder in [Environment]::GetFolderPath('Startup'), [Environment]::GetFolderPath('CommonStartup')) {
        foreach ($f in @(Get-ChildItem -LiteralPath $folder -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'desktop.ini' })) {
            if (& $off 'StartupFolder' $f.Name) { continue }
            $command = '"' + $f.FullName + '"'
            # CreateShortcut on a file that exists only opens it; it is written by Save, which is never called
            if ($f.Extension -eq '.lnk') { $link = $shell.CreateShortcut($f.FullName); $command = '"' + $link.TargetPath + '" ' + $link.Arguments }
            $hive = $(if ($folder -eq [Environment]::GetFolderPath('Startup')) { 'HKCU' } else { 'HKLM' })
            $entries += @{ name = $f.BaseName; command = $command; from = 'startup folder'; hive = $hive; where = 'StartupFolder'; value = $f.Name }
        }
    }
    foreach ($t in @(Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' -and $_.State -ne 'Disabled' })) {
        foreach ($a in @($t.Actions | Where-Object { $_.Execute })) { $entries += @{ name = $t.TaskName; command = '"' + $a.Execute.Trim('"') + '" ' + $a.Arguments; from = 'scheduled task'; folder = $t.TaskPath; task = $t.TaskName } }
    }
    $signed = @{}
    foreach ($e in $entries) {
        $c = [Environment]::ExpandEnvironmentVariables($e.command).Trim()
        $path = if ($c -match '^"([^"]+)"') { $Matches[1] } elseif ($c -match '^(.+?\.(exe|com|scr|cmd|bat|vbs|js|ps1|msc))(\s|$)') { $Matches[1] } else { ($c -split '\s')[0] }
        if ($path -and -not (Split-Path $path -IsAbsolute)) { $cmd = Get-Command -Name $path -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if ($cmd) { $path = $cmd.Source } }
        $e.path = $path
        if (-not $signed.ContainsKey($path)) {
            $signed[$path] = try { if (Test-Path -LiteralPath $path -PathType Leaf) { [string](Get-AuthenticodeSignature -LiteralPath $path).Status } else { 'Missing' } } catch { 'Unknown' }
        }
        $e.signature = $signed[$path]
    }
    @{ items = $entries }
}

# Last, because it can take long. It asks only what this PC already knows; nothing is fetched.
Part 'updates' {
    $results = (New-Object -ComObject Microsoft.Update.AutoUpdate).Results
    $searcher = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher()
    $searcher.Online = $false
    $security = '0fa1201d-4330-4fa8-8ae9-b877473b6441', 'e6cf1350-c01b-414d-a61f-263d14d133b4'
    $waiting = @(foreach ($u in $searcher.Search('IsInstalled=0 and IsHidden=0').Updates) {
        $ids = @($u.Categories | ForEach-Object { [string]$_.CategoryID })
        if (@($ids | Where-Object { $security -contains $_ }).Count) { [string]$u.Title }
    })
    @{
        waiting = $waiting
        searched = $(if ($results.LastSearchSuccessDate) { ([datetime]$results.LastSearchSuccessDate).ToString('yyyy-MM-dd') } else { '' })
        restart = (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')
    }
}
