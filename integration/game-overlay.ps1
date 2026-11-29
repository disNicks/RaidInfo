param([switch]$Check,[int]$Port=4317)
$ErrorActionPreference = 'Stop'
try {
  [Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  $sources = @('GameOverlay.cs', 'QuestPrompt.cs', 'QuestNotice.cs') | ForEach-Object {
    Get-Content -LiteralPath (Join-Path $PSScriptRoot $_) -Raw -Encoding UTF8
  }
  Add-Type -TypeDefinition ($sources -join "`n") -ReferencedAssemblies System.dll,System.Core.dll,System.Drawing.dll,System.Windows.Forms.dll,System.Web.Extensions.dll
  if (-not $Check) {
    $trayIconPath = Join-Path $PSScriptRoot 'raidinfo-tray.ico'
    [RaidInfo.GameOverlay]::Run("http://127.0.0.1:$Port/", $trayIconPath)
  }
} catch {
  [Console]::Error.WriteLine($_.ToString())
  exit 1
}
