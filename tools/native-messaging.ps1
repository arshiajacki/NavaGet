# Native messaging framing for the Windows test tools in this folder; the helper itself is host/host.js.

$script:Utf8 = New-Object Text.UTF8Encoding($false)

function ConvertTo-MessageBytes($Object) {
    $body = $script:Utf8.GetBytes(($Object | ConvertTo-Json -Compress -Depth 8))
    $frame = New-Object byte[] ($body.Length + 4)
    [BitConverter]::GetBytes([int]$body.Length).CopyTo($frame, 0)
    $body.CopyTo($frame, 4)
    return ,$frame
}

function Write-NativeMessage([IO.Stream]$Stream, $Object) {
    $frame = ConvertTo-MessageBytes $Object
    $Stream.Write($frame, 0, $frame.Length)
    $Stream.Flush()
}

function Read-Exactly([IO.Stream]$Stream, [int]$Count) {
    $buf = New-Object byte[] $Count
    $off = 0
    while ($off -lt $Count) {
        $n = $Stream.Read($buf, $off, $Count - $off)
        if ($n -le 0) { return $null }
        $off += $n
    }
    return ,$buf
}

function Read-NativeMessage([IO.Stream]$Stream) {
    $head = Read-Exactly $Stream 4
    if ($null -eq $head) { return $null }
    $body = Read-Exactly $Stream ([BitConverter]::ToInt32($head, 0))
    if ($null -eq $body) { return $null }
    return ($script:Utf8.GetString($body) | ConvertFrom-Json)
}
