$ErrorActionPreference = 'Stop'
$resultPath = Join-Path $PSScriptRoot '..\artifacts\lan-firewall-result.json'
try {
    $ruleName = 'VisaMap-Dev-LAN-5173'
    if (Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue) {
        Remove-NetFirewallRule -Name $ruleName
    }
    New-NetFirewallRule -Name $ruleName -DisplayName 'VisaMap local network TCP 5173' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5173 -RemoteAddress LocalSubnet -InterfaceAlias WLAN -Profile Any | Out-Null
    @{ success = $true; rule = $ruleName; port = 5173; interface = 'WLAN'; remoteAddress = 'LocalSubnet' } | ConvertTo-Json | Set-Content -LiteralPath $resultPath -Encoding UTF8
} catch {
    @{ success = $false; error = $_.Exception.Message } | ConvertTo-Json | Set-Content -LiteralPath $resultPath -Encoding UTF8
    exit 1
}
