# System controls for Spotlight AI: volume, mute, brightness, dark or light mode, Wi-Fi, Bluetooth, media playback.
# What to do comes in two environment variables, so nothing typed ends up in a command line:
#   SPOT_CONTROL = status | volume | mute | brightness | theme | wifi | bluetooth | media | playing
#   SPOT_VALUE   = 0-100 | true/false | dark/light | on/off | play/pause/toggle/next/previous/stop
# The answer is one line of JSON.
$ErrorActionPreference = 'Stop'
$control = $env:SPOT_CONTROL
$value = $env:SPOT_VALUE

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr notify);
    int UnregisterControlChangeNotify(IntPtr notify);
    int GetChannelCount(out int count);
    int SetMasterVolumeLevel(float level, Guid context);
    int SetMasterVolumeLevelScalar(float level, Guid context);
    int GetMasterVolumeLevel(out float level);
    int GetMasterVolumeLevelScalar(out float level);
    int SetChannelVolumeLevel(uint channel, float level, Guid context);
    int SetChannelVolumeLevelScalar(uint channel, float level, Guid context);
    int GetChannelVolumeLevel(uint channel, out float level);
    int GetChannelVolumeLevelScalar(uint channel, out float level);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, Guid context);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid id, int context, IntPtr activation, [MarshalAs(UnmanagedType.IUnknown)] out object endpoint);
}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
    int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice endpoint);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumerator { }

public static class SpotAudio {
    static IAudioEndpointVolume Endpoint() {
        var all = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
        IMMDevice device;
        Marshal.ThrowExceptionForHR(all.GetDefaultAudioEndpoint(0, 1, out device)); // playback, multimedia
        Guid id = typeof(IAudioEndpointVolume).GUID;
        object endpoint;
        Marshal.ThrowExceptionForHR(device.Activate(ref id, 23, IntPtr.Zero, out endpoint));
        return (IAudioEndpointVolume)endpoint;
    }
    public static int GetVolume() { float v; Marshal.ThrowExceptionForHR(Endpoint().GetMasterVolumeLevelScalar(out v)); return (int)Math.Round(v * 100); }
    public static void SetVolume(int percent) { Marshal.ThrowExceptionForHR(Endpoint().SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, percent)) / 100f, Guid.Empty)); }
    public static bool GetMute() { bool m; Marshal.ThrowExceptionForHR(Endpoint().GetMute(out m)); return m; }
    public static void SetMute(bool mute) { Marshal.ThrowExceptionForHR(Endpoint().SetMute(mute, Guid.Empty)); }
}

// Brightness of ordinary monitors, over the monitor cable (DDC/CI). Laptop screens go through WMI instead.
public static class SpotMonitors {
    delegate bool MonitorProc(IntPtr monitor, IntPtr dc, IntPtr rect, IntPtr data);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct PhysicalMonitor { public IntPtr Handle; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Description; }
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorProc proc, IntPtr data);
    [DllImport("dxva2.dll")] static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr monitor, out uint count);
    [DllImport("dxva2.dll")] static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr monitor, uint count, [Out] PhysicalMonitor[] monitors);
    [DllImport("dxva2.dll")] static extern bool GetMonitorBrightness(IntPtr monitor, out uint min, out uint current, out uint max);
    [DllImport("dxva2.dll")] static extern bool SetMonitorBrightness(IntPtr monitor, uint value);
    [DllImport("dxva2.dll")] static extern bool DestroyPhysicalMonitors(uint count, PhysicalMonitor[] monitors);

    // percent < 0 only reads. Returns the brightness of each monitor that answers, in percent, after the change.
    public static int[] Brightness(int percent) {
        var found = new System.Collections.Generic.List<int>();
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (monitor, dc, rect, data) => {
            uint count;
            if (!GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, out count) || count == 0) return true;
            var list = new PhysicalMonitor[count];
            if (!GetPhysicalMonitorsFromHMONITOR(monitor, count, list)) return true;
            foreach (var one in list) {
                uint min, current, max;
                if (!GetMonitorBrightness(one.Handle, out min, out current, out max) || max <= min) continue;
                if (percent >= 0) {
                    uint target = (uint)Math.Round(min + (max - min) * Math.Max(0, Math.Min(100, percent)) / 100.0);
                    if (SetMonitorBrightness(one.Handle, target)) current = target;
                }
                found.Add((int)Math.Round((current - min) * 100.0 / (max - min)));
            }
            DestroyPhysicalMonitors(count, list);
            return true;
        }, IntPtr.Zero);
        return found.ToArray();
    }
}

public static class SpotTheme {
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr w, string l, uint flags, uint timeout, out IntPtr result);
    public static void Announce() { IntPtr r; SendMessageTimeout((IntPtr)0xffff, 0x001A, IntPtr.Zero, "ImmersiveColorSet", 2, 500, out r); }
}
'@

function Get-LaptopBrightness {
    try { return [int](Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness } catch { return $null }
}

# Windows' radio switches answer later (WinRT); this waits for the answer.
function Wait-Async($operation, $type) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
    $task.Wait(15000) | Out-Null
    return $task.Result
}

function Get-Radios {
    [Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime] | Out-Null
    [Windows.Devices.Radios.RadioAccessStatus, Windows.System.Devices, ContentType = WindowsRuntime] | Out-Null
    Wait-Async ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]) | Out-Null
    return @(Wait-Async ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]))
}

# The player Windows shows in its own media flyout (a music app, a browser tab with a video), or nothing.
# 'status' and 'media' read only its state. The title is read by 'playing' alone: it comes from a web page or a file, not
# from the user, so the app treats that answer as outside text (safety.js).
function Get-MediaSession {
    [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
    $manager = Wait-Async ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    return $manager.GetCurrentSession()
}

$themeKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
$answer = @{ ok = $true }
try {
    switch ($control) {
        'status' {
            $answer.volume = [SpotAudio]::GetVolume()
            $answer.muted = [SpotAudio]::GetMute()
            $laptop = Get-LaptopBrightness
            $answer.brightness = if ($null -ne $laptop) { @($laptop) } else { @([SpotMonitors]::Brightness(-1)) }
            $answer.theme = if ((Get-ItemProperty $themeKey).AppsUseLightTheme -eq 0) { 'dark' } else { 'light' }
            $answer.radios = @(Get-Radios | ForEach-Object { @{ kind = [string]$_.Kind; state = [string]$_.State } })
            $answer.media = ''
            try { $session = Get-MediaSession; if ($session) { $answer.media = [string]$session.GetPlaybackInfo().PlaybackStatus } } catch { }
        }
        'playing' {
            $answer.state = ''
            $session = Get-MediaSession
            if ($session) {
                $answer.state = [string]$session.GetPlaybackInfo().PlaybackStatus
                $answer.app = [string]$session.SourceAppUserModelId
                [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
                $props = Wait-Async ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
                if ($props) { $answer.title = [string]$props.Title; $answer.artist = [string]$props.Artist; $answer.album = [string]$props.AlbumTitle }
            }
        }
        'media' {
            $session = Get-MediaSession
            if (-not $session) { $answer.ok = $false; $answer.error = 'Nothing that plays music or video is open right now.' }
            else {
                $done = $false
                if ($value -eq 'play') { $done = Wait-Async ($session.TryPlayAsync()) ([bool]) }
                elseif ($value -eq 'pause') { $done = Wait-Async ($session.TryPauseAsync()) ([bool]) }
                elseif ($value -eq 'toggle') { $done = Wait-Async ($session.TryTogglePlayPauseAsync()) ([bool]) }
                elseif ($value -eq 'next') { $done = Wait-Async ($session.TrySkipNextAsync()) ([bool]) }
                elseif ($value -eq 'previous') { $done = Wait-Async ($session.TrySkipPreviousAsync()) ([bool]) }
                elseif ($value -eq 'stop') { $done = Wait-Async ($session.TryStopAsync()) ([bool]) }
                if (-not $done) { $answer.ok = $false; $answer.error = 'The player did not take that.' }
                else { Start-Sleep -Milliseconds 300; $answer.playing = [string]$session.GetPlaybackInfo().PlaybackStatus }
            }
        }
        'volume' { [SpotAudio]::SetVolume([int]$value); $answer.volume = [SpotAudio]::GetVolume() }
        'mute' { [SpotAudio]::SetMute($value -eq 'true'); $answer.muted = [SpotAudio]::GetMute() }
        'brightness' {
            $laptop = Get-LaptopBrightness
            if ($null -ne $laptop) {
                Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = [byte][int]$value } | Out-Null
                $answer.brightness = @(Get-LaptopBrightness)
            } else {
                $answer.brightness = @([SpotMonitors]::Brightness([int]$value))
                if ($answer.brightness.Count -eq 0) { $answer.ok = $false; $answer.error = 'No screen here lets its brightness be set from the PC.' }
            }
        }
        'theme' {
            $light = if ($value -eq 'light') { 1 } else { 0 }
            Set-ItemProperty $themeKey AppsUseLightTheme $light -Type DWord
            Set-ItemProperty $themeKey SystemUsesLightTheme $light -Type DWord
            [SpotTheme]::Announce()
            $answer.theme = $value
        }
        { $_ -in 'wifi', 'bluetooth' } {
            $kind = if ($control -eq 'wifi') { 'WiFi' } else { 'Bluetooth' }
            $radio = Get-Radios | Where-Object { [string]$_.Kind -eq $kind } | Select-Object -First 1
            if (-not $radio) { $answer.ok = $false; $answer.error = "This PC has no $control radio." }
            else {
                $state = if ($value -eq 'on') { [Windows.Devices.Radios.RadioState]::On } else { [Windows.Devices.Radios.RadioState]::Off }
                $result = Wait-Async ($radio.SetStateAsync($state)) ([Windows.Devices.Radios.RadioAccessStatus])
                if ([string]$result -ne 'Allowed') { $answer.ok = $false; $answer.error = "Windows did not allow it ($result)." }
                $answer.state = [string]$radio.State
            }
        }
        default { $answer.ok = $false; $answer.error = "Unknown control: $control" }
    }
} catch {
    $answer.ok = $false
    $answer.error = $_.Exception.Message
}
$answer | ConvertTo-Json -Compress -Depth 4
