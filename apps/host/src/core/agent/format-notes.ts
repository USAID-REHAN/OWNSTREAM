/**
 * The example script placed in the approved_scripts folder on the first run. It works in the current
 * folder, which is the workspace folder of the task. Links are skipped, and so are files that are not UTF-8.
 */
export const FORMAT_NOTES_SCRIPT = String.raw`# Removes spaces and tabs at the end of lines in all .md and .txt files of the workspace folder.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$utf8 = New-Object System.Text.UTF8Encoding $false, $true
$root = (Get-Location).ProviderPath
$script:changed = 0

function Format-Folder([string]$folder) {
  foreach ($item in Get-ChildItem -LiteralPath $folder) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
    if ($item.PSIsContainer) { Format-Folder $item.FullName; continue }
    if ($item.Extension -notin '.md', '.txt') { continue }

    $name = $item.FullName.Substring($root.Length).TrimStart('\')
    $bytes = [IO.File]::ReadAllBytes($item.FullName)
    try { $before = $utf8.GetString($bytes) } catch { Write-Output "Skipped (not UTF-8): $name"; continue }
    $after = [regex]::Replace($before, '[ \t]+(?=\r?\n|$)', '')
    if ($after -ne $before) {
      [IO.File]::WriteAllBytes($item.FullName, $utf8.GetBytes($after))
      $script:changed++
      Write-Output "Cleaned: $name"
    }
  }
}

Format-Folder $root
Write-Output "Done. Files changed: $($script:changed)"
`;
