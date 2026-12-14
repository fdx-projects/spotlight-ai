# Text out of a picture or a scanned PDF, with the OCR that is part of Windows (nothing leaves the PC).
# The request comes in environment variables: SPOT_OCR_FILE (full path), SPOT_OCR_PAGES (most PDF pages),
# SPOT_OCR_LANGS (language codes in order of preference). The answer is one line of JSON.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$answer = @{ ok = $true; text = ''; pages = 0; language = '' }
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
    [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime] | Out-Null
    [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
    [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
    [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime] | Out-Null
    [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime] | Out-Null

    $methods = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
    $asTask = ($methods | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    $asTaskPlain = ($methods | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
    function Wait-Op($operation, $type) {
        $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
        if (-not $task.Wait(60000)) { throw 'Windows took too long' }
        return $task.Result
    }
    function Wait-Action($action) {
        $task = $asTaskPlain.Invoke($null, @($action))
        if (-not $task.Wait(60000)) { throw 'Windows took too long' }
    }

    # The engine: the first of the wanted languages Windows has a recognizer for, else the one for the user's own languages.
    $engine = $null
    foreach ($code in ($env:SPOT_OCR_LANGS -split ',')) {
        if (-not $code) { continue }
        try {
            $language = [Windows.Globalization.Language]::new($code)
            if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($language)) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language) }
        } catch { }
        if ($engine) { break }
    }
    if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
    if (-not $engine) { throw 'Windows has no text recognition language installed (Settings, Time and language, Language, a language''s options)' }
    $answer.language = $engine.RecognizerLanguage.LanguageTag
    $most = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension

    function Read-Stream($stream) {
        $decoder = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $transform = [Windows.Graphics.Imaging.BitmapTransform]::new()
        $longest = [Math]::Max($decoder.OrientedPixelWidth, $decoder.OrientedPixelHeight)
        if ($longest -gt $most) {
            $transform.ScaledWidth = [uint32]($decoder.PixelWidth * $most / $longest)
            $transform.ScaledHeight = [uint32]($decoder.PixelHeight * $most / $longest)
            $transform.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
        }
        # A phone photo lies on its side in the file and says so in its data: turn it the way it was taken.
        $bitmap = Wait-Op ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $transform, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $result = Wait-Op ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        $bitmap.Dispose()
        return (($result.Lines | ForEach-Object { $_.Text }) -join "`n")
    }

    $file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:SPOT_OCR_FILE)) ([Windows.Storage.StorageFile])
    if ($env:SPOT_OCR_FILE -match '\.pdf$') {
        $document = Wait-Op ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
        $count = [Math]::Min([int]$document.PageCount, [Math]::Max(1, [int]$env:SPOT_OCR_PAGES))
        $parts = New-Object System.Collections.Generic.List[string]
        for ($i = 0; $i -lt $count; $i++) {
            $page = $document.GetPage($i)
            $options = [Windows.Data.Pdf.PdfPageRenderOptions]::new()
            # A page's size is given in 96ths of an inch; about 200 dots an inch is what the recognizer reads well.
            $options.DestinationWidth = [uint32][Math]::Min(3000, [Math]::Max(1000, $page.Size.Width * 200 / 96))
            $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
            Wait-Action ($page.RenderToStreamAsync($stream, $options))
            $text = Read-Stream $stream
            if ($text) { $parts.Add($text) }
            $stream.Dispose()
            $page.Dispose()
        }
        $answer.pages = $count
        $answer.text = $parts -join "`n`n"
    } else {
        $stream = Wait-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        $answer.text = Read-Stream $stream
        $stream.Dispose()
        $answer.pages = 1
    }
} catch {
    $answer.ok = $false
    $answer.error = [string]$_.Exception.Message
    if ($_.Exception.InnerException) { $answer.error = [string]$_.Exception.InnerException.Message }
}
$answer | ConvertTo-Json -Compress
