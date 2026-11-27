param(
    [Parameter(Mandatory = $true)]
    [string]$HtmlPath,

    [Parameter(Mandatory = $true)]
    [string]$PdfPath
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $HtmlPath)) {
    Write-Error "Arquivo HTML não encontrado: $HtmlPath"
    exit 1
}

$edgePaths = @(
    "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
)

$edge = $edgePaths | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

if (-not $edge) {
    Write-Error "Microsoft Edge não encontrado nos caminhos padrão."
    exit 1
}

$resolvedHtml = (Resolve-Path -LiteralPath $HtmlPath).Path
$pdfDir = Split-Path -Parent $PdfPath
if ($pdfDir -and -not (Test-Path -LiteralPath $pdfDir)) {
    New-Item -ItemType Directory -Path $pdfDir -Force | Out-Null
}

& $edge --headless --disable-gpu --no-pdf-header-footer --print-to-pdf="$PdfPath" "$resolvedHtml"

if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $PdfPath)) {
    Write-Error "Falha ao gerar o PDF em: $PdfPath"
    exit 1
}

Write-Output "PDF gerado com sucesso: $PdfPath"
