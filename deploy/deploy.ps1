<#
  Alle vier Apps laufen in einem Server-Prozess (ein Container). Deshalb baut und startet immer das Taskboard-Repo
  den Stand aller vier Repos – dieses Skript ruft nur dessen deploy.ps1 auf. Die Repos müssen nebeneinander liegen:
  C:\SoftwareDevelopment\Taskboard, ...\Management, ...\Calender, ...\Notes.

    .\deploy\deploy.ps1
    .\deploy\deploy.ps1 -SkipChecks   (ohne vorheriges Bauen und Testen aller Repos)
#>
param([switch]$SkipChecks)

$deploy = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) 'Taskboard\deploy\deploy.ps1'
if (-not (Test-Path $deploy)) { throw "$deploy fehlt: Das Taskboard-Repo muss neben diesem Repo liegen." }
& $deploy -SkipChecks:$SkipChecks
