const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];

function findEdgeExecutable() {
  for (const candidate of EDGE_PATHS) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInlineMarkdown(text) {
  let html = escapeHtml(text);
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  return html;
}

/**
 * Converte Markdown no padrão oficial das atas do PET-SI para HTML semântico para o Mini Editor A4.
 */
function markdownToAtaHtmlBody(markdown) {
  const lines = String(markdown || '').split(/\r?\n/);
  const out = [];
  let inListLevel = 0;

  const closeListsTo = (targetLevel) => {
    while (inListLevel > targetLevel) {
      out.push('</ul>');
      inListLevel--;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      closeListsTo(0);
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      closeListsTo(0);
      out.push('<hr>');
      continue;
    }

    const h1Match = trimmed.match(/^#\s+(.+)$/);
    if (h1Match) {
      closeListsTo(0);
      out.push(`<h1 class="ata-doc-title">${formatInlineMarkdown(h1Match[1])}</h1>`);
      continue;
    }

    const h2Match = trimmed.match(/^##\s+(.+)$/);
    if (h2Match) {
      closeListsTo(0);
      out.push(`<h2>${formatInlineMarkdown(h2Match[1])}</h2>`);
      continue;
    }

    const h3Match = trimmed.match(/^###\s+(.+)$/);
    if (h3Match) {
      closeListsTo(0);
      out.push(`<h3>${formatInlineMarkdown(h3Match[1])}</h3>`);
      continue;
    }

    const subBulletMatch = rawLine.match(/^\s{2,}[*+-]\s+(.+)$/);
    if (subBulletMatch) {
      if (inListLevel === 0) {
        out.push('<ul>');
        inListLevel = 1;
      }
      if (inListLevel === 1) {
        out.push('<ul>');
        inListLevel = 2;
      }
      out.push(`<li>${formatInlineMarkdown(subBulletMatch[1])}</li>`);
      continue;
    }

    const bulletMatch = rawLine.match(/^\s*[*+-]\s+(.+)$/);
    if (bulletMatch) {
      if (inListLevel === 2) {
        closeListsTo(1);
      } else if (inListLevel === 0) {
        out.push('<ul>');
        inListLevel = 1;
      }
      out.push(`<li>${formatInlineMarkdown(bulletMatch[1])}</li>`);
      continue;
    }

    closeListsTo(0);
    out.push(`<p>${formatInlineMarkdown(trimmed)}</p>`);
  }

  closeListsTo(0);
  return out.join('\n  ');
}

/**
 * Monta o documento HTML A4 completo (com Cabeçalho Institucional obrigatório da UFU / FACOM / PET-SI)
 * aceitando tanto HTML rico vindo do Mini Editor (htmlBody) quanto texto Markdown.
 */
function buildFullAtaHtml({ htmlBody = '', markdown = '', options = {} }) {
  const {
    showInstitutionalHeader = true,
    logoBase64 = null,
    groupName = 'Programa de Educação Tutorial — Sistemas de Informação (PET-SI)',
    institution = 'UNIVERSIDADE FEDERAL DE UBERLÂNDIA • FACOM'
  } = options;

  const finalBodyHtml = htmlBody && htmlBody.trim()
    ? htmlBody.trim()
    : markdownToAtaHtmlBody(markdown);

  let headerBlock = '';
  if (showInstitutionalHeader) {
    const imgTag = logoBase64
      ? `<img src="data:image/png;base64,${logoBase64}" alt="Logo PET-SI" class="inst-logo">`
      : '';
    headerBlock = `
  <div class="inst-header">
    ${imgTag}
    <div class="inst-text">
      <div class="inst-uni">${escapeHtml(institution)}</div>
      <div class="inst-group">${escapeHtml(groupName)}</div>
    </div>
  </div>`;
  }

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>ATA DE REUNIÃO – PET-SI UFU</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Nunito+Sans:ital,opsz,wght@0,6..12,400;0,6..12,600;0,6..12,700;0,6..12,800;1,6..12,400&display=swap" rel="stylesheet">
  <style>
    @page {
      size: A4;
      margin: 22mm 24mm 22mm 24mm;
    }
    body {
      font-family: 'Nunito Sans', 'Segoe UI', Arial, sans-serif;
      font-size: 11.5pt;
      line-height: 1.55;
      color: #1F2937;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .inst-header {
      display: flex;
      align-items: center;
      gap: 14pt;
      padding-bottom: 11pt;
      margin-bottom: 16pt;
      border-bottom: 2px solid #201B72;
    }
    .inst-logo {
      width: 42pt;
      height: 42pt;
      border-radius: 8pt;
      object-fit: contain;
    }
    .inst-uni {
      font-size: 10.5pt;
      font-weight: 800;
      color: #191556;
      text-transform: uppercase;
      letter-spacing: 0.4pt;
    }
    .inst-group {
      font-size: 10pt;
      font-weight: 600;
      color: #4B5563;
      margin-top: 2pt;
    }
    h1, .ata-doc-title {
      font-size: 16.5pt;
      font-weight: 800;
      color: #111827;
      text-align: center;
      margin-top: 0;
      margin-bottom: 16pt;
    }
    h2 {
      font-size: 13.5pt;
      font-weight: 800;
      color: #191556;
      margin-top: 16pt;
      margin-bottom: 8pt;
    }
    h3 {
      font-size: 12pt;
      font-weight: 700;
      color: #1F2937;
      margin-top: 12pt;
      margin-bottom: 6pt;
    }
    p {
      margin-top: 0;
      margin-bottom: 8pt;
      text-align: left;
    }
    ul {
      margin-top: 4pt;
      margin-bottom: 10pt;
      padding-left: 20pt;
      list-style-type: disc;
    }
    ul ul {
      margin-top: 4pt;
      margin-bottom: 4pt;
      padding-left: 18pt;
      list-style-type: circle;
    }
    li {
      margin-bottom: 6pt;
    }
    strong, b {
      font-weight: 700;
      color: #111827;
    }
    hr {
      border: none;
      border-top: 1px solid #CBD5E1;
      margin: 16pt 0;
    }
    mark, .hl-yellow {
      background-color: #FEF08A;
      color: #111827;
      padding: 1px 4px;
      border-radius: 3px;
    }
    .hl-lilac {
      background-color: #E0E7FF;
      color: #111827;
      padding: 1px 4px;
      border-radius: 3px;
    }
    .hl-green {
      background-color: #BBF7D0;
      color: #111827;
      padding: 1px 4px;
      border-radius: 3px;
    }
  </style>
</head>
<body>${headerBlock}
  ${finalBodyHtml}
</body>
</html>`;
}

/**
 * Gera um arquivo PDF oficial a partir do conteúdo do Mini Editor (HTML ou Markdown) usando Microsoft Edge Headless.
 */
async function generatePdfDocument({ htmlBody = '', markdown = '', outputPdfPath, options = {} }) {
  const edgeExe = findEdgeExecutable();
  if (!edgeExe) {
    throw new Error('Microsoft Edge não foi encontrado nos caminhos padrão do Windows.');
  }

  const absPdfPath = path.resolve(outputPdfPath);
  const outDir = path.dirname(absPdfPath);
  await fsp.mkdir(outDir, { recursive: true });

  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const tempHtmlPath = path.join(os.tmpdir(), `petsi_ata_${stamp}.html`);
  const htmlContent = buildFullAtaHtml({ htmlBody, markdown, options });
  await fsp.writeFile(tempHtmlPath, htmlContent, 'utf8');

  try {
    await execFileAsync(edgeExe, [
      '--headless',
      '--disable-gpu',
      '--no-pdf-header-footer',
      `--print-to-pdf=${absPdfPath}`,
      tempHtmlPath
    ], { timeout: 35000 });

    if (!fs.existsSync(absPdfPath)) {
      throw new Error('O Microsoft Edge concluiu a execução, mas o arquivo PDF não foi gerado.');
    }
    return absPdfPath;
  } finally {
    await fsp.unlink(tempHtmlPath).catch(() => {});
  }
}

module.exports = {
  findEdgeExecutable,
  markdownToAtaHtmlBody,
  buildFullAtaHtml,
  generatePdfDocument
};
