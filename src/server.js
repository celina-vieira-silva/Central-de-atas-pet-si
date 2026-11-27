const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');

const {
  extractDateFromName,
  formatAtaPdfFilename,
  formatRawInputFilename,
  buildDriveMeetingQueue,
  sortMarkdownDeliverables
} = require('./utils/namingUtils');

const {
  markdownToAtaHtmlBody,
  buildFullAtaHtml,
  generatePdfDocument
} = require('./services/pdfService');

const {
  extractDriveFolderId,
  checkDriveStatus,
  discoverDriveFolders,
  listFolderFiles,
  listSubfolders,
  downloadOrExportDriveFile,
  uploadFileToDriveFolder,
  renameDriveFile
} = require('./services/driveService');

const {
  generateAtaWithAI
} = require('./services/aiService');

const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SCRATCH_DIR = path.join(os.tmpdir(), 'petsi-atas-workspace');
const UPLOADS_DIR = path.join(SCRATCH_DIR, 'uploads');
const OUTPUT_DIR = path.join(SCRATCH_DIR, 'output');
const CONFIG_LOCAL_PATH = path.join(ROOT_DIR, 'config.local.json');
const CONFIG_EXAMPLE_PATH = path.join(ROOT_DIR, 'config.example.json');
const LOGO_PNG_PATH = path.join(PUBLIC_DIR, 'assets', 'logo_pet.png');

const PORT = Number(process.env.PORT) || 3000;

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf'
};

async function ensureDirs() {
  await fsp.mkdir(UPLOADS_DIR, { recursive: true });
  await fsp.mkdir(OUTPUT_DIR, { recursive: true });
}

async function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_LOCAL_PATH)) {
      const raw = await fsp.readFile(CONFIG_LOCAL_PATH, 'utf8');
      return JSON.parse(raw);
    }
    const raw = await fsp.readFile(CONFIG_EXAMPLE_PATH, 'utf8');
    return JSON.parse(raw);
  } catch (_) {
    return {
      groupName: 'Programa de Educação Tutorial — Sistemas de Informação (PET-SI)',
      institution: 'UNIVERSIDADE FEDERAL DE UBERLÂNDIA • FACOM',
      tutorName: 'Tutor(a)',
      authorName: '',
      members: [],
      glossary: [],
      drive: { renameInputFiles: true },
      pdf: { showInstitutionalHeader: true, defaultYear: '2026' },
      ai: { geminiApiKey: '', model: 'gemini-2.5-flash' }
    };
  }
}

async function saveConfig(newConfig) {
  const current = await loadConfig();
  const incomingDrive = newConfig.drive || {};

  const mergedDrive = {
    ...(current.drive || {}),
    ...incomingDrive
  };

  if (incomingDrive.rootFolderId !== undefined) {
    mergedDrive.rootFolderId = extractDriveFolderId(incomingDrive.rootFolderId);
  }
  if (incomingDrive.inputFolderId !== undefined) {
    mergedDrive.inputFolderId = extractDriveFolderId(incomingDrive.inputFolderId);
  }
  if (incomingDrive.outputFolderId !== undefined) {
    mergedDrive.outputFolderId = extractDriveFolderId(incomingDrive.outputFolderId);
  }

  const merged = {
    ...current,
    ...newConfig,
    drive: mergedDrive,
    pdf: { ...(current.pdf || {}), ...(newConfig.pdf || {}) },
    ai: { ...(current.ai || {}), ...(newConfig.ai || {}) }
  };

  await fsp.writeFile(CONFIG_LOCAL_PATH, JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

function getLogoBase64() {
  try {
    if (fs.existsSync(LOGO_PNG_PATH)) {
      return fs.readFileSync(LOGO_PNG_PATH).toString('base64');
    }
  } catch (_) {}
  return null;
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        reject(new Error('JSON inválido no corpo da requisição.'));
      }
    });
    req.on('error', reject);
  });
}

async function handleApi(req, res, pathname) {
  // 1. GET /api/config
  if (req.method === 'GET' && pathname === '/api/config') {
    const config = await loadConfig();
    return sendJson(res, 200, {
      ok: true,
      config: {
        ...config,
        ai: {
          ...(config.ai || {}),
          hasApiKey: Boolean(config.ai?.geminiApiKey || process.env.GEMINI_API_KEY)
        }
      }
    });
  }

  // 2. POST /api/config
  if (req.method === 'POST' && pathname === '/api/config') {
    const body = await readJsonBody(req);
    const saved = await saveConfig(body);
    return sendJson(res, 200, {
      ok: true,
      config: {
        ...saved,
        ai: {
          ...(saved.ai || {}),
          hasApiKey: Boolean(saved.ai?.geminiApiKey || process.env.GEMINI_API_KEY)
        }
      }
    });
  }

  // 3. POST /api/upload (Arquivos locais do PC)
  if (req.method === 'POST' && pathname === '/api/upload') {
    const body = await readJsonBody(req);
    const files = Array.isArray(body.files) ? body.files : [];
    const config = await loadConfig();
    const defaultYear = config.pdf?.defaultYear || '2026';

    const savedFiles = [];
    let detectedDate = null;

    for (const f of files) {
      if (!f.name || !f.dataBase64) continue;
      const extMatch = String(f.name).match(/(\.[a-zA-Z0-9]+)$/);
      const ext = extMatch ? extMatch[1].toLowerCase() : '.m4a';
      const safeAsciiName = `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext}`;
      const destPath = path.join(UPLOADS_DIR, safeAsciiName);
      const buffer = Buffer.from(f.dataBase64, 'base64');
      await fsp.writeFile(destPath, buffer);

      const dateInfo = extractDateFromName(f.name, defaultYear);
      if (!detectedDate && dateInfo) detectedDate = dateInfo;

      savedFiles.push({
        originalName: f.name,
        savedPath: destPath,
        size: buffer.length,
        dateInfo
      });
    }

    return sendJson(res, 200, {
      ok: true,
      files: savedFiles,
      detectedDate
    });
  }

  // 4. POST /api/recorder/save (Salva o áudio gravado na barra superior e já arquiva na pasta "Áudios" do Drive)
  if (req.method === 'POST' && pathname === '/api/recorder/save') {
    const body = await readJsonBody(req);
    const config = await loadConfig();
    const defaultYear = config.pdf?.defaultYear || '2026';

    const sequenceNumber = Number(body.sequenceNumber) || 1;
    const meetingDate = body.meetingDate || new Date().toLocaleDateString('pt-BR');
    const ext = body.extension || '.webm';
    const standardizedAudioName = formatRawInputFilename(
      sequenceNumber,
      meetingDate,
      `gravacao${ext}`,
      null,
      defaultYear
    );

    const localAudioPath = path.join(UPLOADS_DIR, standardizedAudioName);
    const buffer = Buffer.from(body.dataBase64 || '', 'base64');
    await fsp.writeFile(localAudioPath, buffer);

    let driveUpload = null;
    let driveWarning = null;

    if (config.drive?.inputFolderId) {
      try {
        driveUpload = await uploadFileToDriveFolder(
          localAudioPath,
          config.drive.inputFolderId,
          standardizedAudioName
        );
      } catch (err) {
        driveWarning = `Áudio salvo localmente (${standardizedAudioName}), mas não foi possível enviar ao Drive agora: ${err.message}`;
      }
    }

    return sendJson(res, 200, {
      ok: true,
      fileName: standardizedAudioName,
      localPath: localAudioPath,
      driveUpload,
      driveWarning
    });
  }

  // 5. POST /api/ai/generate (Executa Agente 1 Transcritor + Agente 2 Redator da Ata)
  if (req.method === 'POST' && pathname === '/api/ai/generate') {
    const body = await readJsonBody(req);
    const config = await loadConfig();
    const filePaths = Array.isArray(body.filePaths) ? body.filePaths : [];
    const rawNotes = body.rawNotes || '';
    const existingTranscription = body.existingTranscription || '';
    const meetingDate = body.meetingDate || '27/07/2026';

    const result = await generateAtaWithAI({
      filePaths,
      rawNotes,
      existingTranscription,
      meetingDate,
      config
    });

    const htmlBody = markdownToAtaHtmlBody(result.markdown || '');

    return sendJson(res, 200, {
      ok: true,
      ...result,
      htmlBody
    });
  }

  // 6. POST /api/pdf/generate (Botão 1: "Exportar PDF Oficial (Local / Avulsa)")
  if (req.method === 'POST' && pathname === '/api/pdf/generate') {
    const body = await readJsonBody(req);
    const config = await loadConfig();
    const defaultYear = config.pdf?.defaultYear || '2026';

    const sequenceNumber = Number(body.sequenceNumber) || 1;
    const meetingDate = body.meetingDate || `27/07/${defaultYear}`;
    const fileName = formatAtaPdfFilename(sequenceNumber, meetingDate, defaultYear);
    const outputPdfPath = path.join(OUTPUT_DIR, fileName);

    await generatePdfDocument({
      htmlBody: body.htmlBody || '',
      markdown: sortMarkdownDeliverables(body.markdown || ''),
      outputPdfPath,
      options: {
        showInstitutionalHeader: true,
        logoBase64: getLogoBase64(),
        groupName: config.groupName || 'Programa de Educação Tutorial — Sistemas de Informação (PET-SI)',
        institution: config.institution || 'UNIVERSIDADE FEDERAL DE UBERLÂNDIA • FACOM'
      }
    });

    const pdfBuffer = await fsp.readFile(outputPdfPath);

    return sendJson(res, 200, {
      ok: true,
      fileName,
      localPath: outputPdfPath,
      pdfBase64: pdfBuffer.toString('base64')
    });
  }

  // 7. GET /api/drive/status
  if (req.method === 'GET' && pathname === '/api/drive/status') {
    const status = await checkDriveStatus();
    const config = await loadConfig();
    return sendJson(res, 200, {
      ok: true,
      status,
      driveConfig: config.drive || {}
    });
  }

  // 8. POST /api/drive/discover (Auto-Detectar Pastas + Listar Subpastas para o Seletor Visual)
  if (req.method === 'POST' && pathname === '/api/drive/discover') {
    const discovered = await discoverDriveFolders();
    const saved = await saveConfig({
      drive: {
        rootFolderId: discovered.rootFolderId,
        inputFolderId: discovered.inputFolderId,
        outputFolderId: discovered.outputFolderId,
        inputFolderName: discovered.inputFolderName,
        outputFolderName: discovered.outputFolderName,
        renameInputFiles: true
      }
    });
    return sendJson(res, 200, {
      ok: true,
      discovered,
      driveConfig: saved.drive
    });
  }

  // 9. POST /api/drive/folders (Lista subpastas para o Seletor Visual na Tela 3)
  if (req.method === 'POST' && pathname === '/api/drive/folders') {
    const body = await readJsonBody(req);
    const config = await loadConfig();
    const parentId = body.parentFolderId || config.drive?.rootFolderId || '';
    const folders = await listSubfolders(parentId);
    return sendJson(res, 200, {
      ok: true,
      parentFolderId: parentId,
      folders
    });
  }

  // 10. GET /api/drive/scan (Varre as pastas de Entrada e Atas Prontas no Drive e monta a fila cronológica)
  if (req.method === 'GET' && pathname === '/api/drive/scan') {
    let config = await loadConfig();
    const defaultYear = config.pdf?.defaultYear || '2026';

    if (!config.drive?.inputFolderId || !config.drive?.outputFolderId) {
      const discovered = await discoverDriveFolders();
      config = await saveConfig({ drive: discovered });
    }

    const [rawItems, finishedItems, subfolders] = await Promise.all([
      listFolderFiles(config.drive?.inputFolderId),
      listFolderFiles(config.drive?.outputFolderId),
      listSubfolders(config.drive?.rootFolderId)
    ]);

    const rawFiles = rawItems.filter((f) => f.mimeType !== 'application/vnd.google-apps.folder');
    const finishedFiles = finishedItems.filter((f) => f.mimeType !== 'application/vnd.google-apps.folder');

    const queue = buildDriveMeetingQueue(rawFiles, finishedFiles, defaultYear);

    let maxNum = 0;
    for (const q of queue) {
      if (q.sequenceNumber && q.sequenceNumber > maxNum) maxNum = q.sequenceNumber;
    }
    for (const f of finishedFiles) {
      const m = String(f.name || '').match(/^\s*(\d{1,3})\s*[-–]/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }

    return sendJson(res, 200, {
      ok: true,
      driveConfig: config.drive,
      subfolders,
      rawFilesCount: rawFiles.length,
      finishedFilesCount: finishedFiles.length,
      nextSequenceNumber: maxNum + 1,
      queue,
      finishedFiles
    });
  }

  // 11. POST /api/drive/import-raw (Baixa o arquivo bruto selecionado na Coluna 1 para `scratch/uploads`)
  if (req.method === 'POST' && pathname === '/api/drive/import-raw') {
    const body = await readJsonBody(req);
    const files = Array.isArray(body.files) ? body.files : [];
    const downloadedPaths = [];

    for (const f of files) {
      if (!f.id) continue;
      const localPath = await downloadOrExportDriveFile(
        f.id,
        f.name,
        f.mimeType,
        UPLOADS_DIR
      );
      downloadedPaths.push({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        partNumber: f.partNumber || null,
        localPath
      });
    }

    return sendJson(res, 200, {
      ok: true,
      downloaded: downloadedPaths
    });
  }

  // 12. POST /api/drive/publish (Botão 2: "Finalizar e Publicar no Google Drive" + Fallback Local Automático)
  if (req.method === 'POST' && pathname === '/api/drive/publish') {
    const body = await readJsonBody(req);
    const config = await loadConfig();
    const defaultYear = config.pdf?.defaultYear || '2026';

    const sequenceNumber = Number(body.sequenceNumber) || 1;
    const meetingDate = body.meetingDate || `27/07/${defaultYear}`;
    const fileName = formatAtaPdfFilename(sequenceNumber, meetingDate, defaultYear);
    const outputPdfPath = path.join(OUTPUT_DIR, fileName);

    // 1. Sempre gera primeiro o PDF oficial com Cabeçalho Institucional
    await generatePdfDocument({
      htmlBody: body.htmlBody || '',
      markdown: sortMarkdownDeliverables(body.markdown || ''),
      outputPdfPath,
      options: {
        showInstitutionalHeader: true,
        logoBase64: getLogoBase64(),
        groupName: config.groupName || 'Programa de Educação Tutorial — Sistemas de Informação (PET-SI)',
        institution: config.institution || 'UNIVERSIDADE FEDERAL DE UBERLÂNDIA • FACOM'
      }
    });

    const pdfBuffer = await fsp.readFile(outputPdfPath);

    try {
      // 2. Faz o upload/update para a pasta "Atas Prontas" no Google Drive
      const uploadResult = await uploadFileToDriveFolder(
        outputPdfPath,
        config.drive?.outputFolderId,
        fileName
      );

      // 3. Renomeia e organiza os arquivos brutos originais na pasta "Áudios" do Drive
      const renamedInputs = [];
      const sourceDriveFiles = Array.isArray(body.sourceDriveFiles) ? body.sourceDriveFiles : [];
      if (sourceDriveFiles.length > 0) {
        const isMulti = sourceDriveFiles.length > 1;
        for (let i = 0; i < sourceDriveFiles.length; i++) {
          const src = sourceDriveFiles[i];
          if (!src.id) continue;
          const partNum = isMulti ? (src.partNumber || i + 1) : null;
          const newRawName = formatRawInputFilename(
            sequenceNumber,
            meetingDate,
            src.name,
            partNum,
            defaultYear
          );
          if (newRawName !== src.name) {
            const r = await renameDriveFile(src.id, newRawName);
            if (r) renamedInputs.push(r);
          }
        }
      }

      return sendJson(res, 200, {
        ok: true,
        fallbackLocal: false,
        fileName,
        uploadResult,
        renamedInputs
      });
    } catch (driveErr) {
      // Fallback de segurança: se o Drive falhar, devolve o PDF pronto para o navegador baixar localmente!
      return sendJson(res, 200, {
        ok: true,
        fallbackLocal: true,
        driveError: driveErr.message,
        fileName,
        pdfBase64: pdfBuffer.toString('base64')
      });
    }
  }

  return sendJson(res, 404, { ok: false, error: `Rota não encontrada: ${pathname}` });
}

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    if (pathname.startsWith('/api/')) {
      return await handleApi(req, res, pathname);
    }

    let relPath = pathname === '/' ? '/index.html' : pathname;
    relPath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const filePath = path.join(PUBLIC_DIR, relPath);

    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Arquivo não encontrado.');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = STATIC_MIME[ext] || 'application/octet-stream';
    const content = await fsp.readFile(filePath);
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  } catch (err) {
    console.error('[Erro no Servidor]:', err);
    sendJson(res, 500, {
      ok: false,
      error: err.message || 'Erro interno no servidor.'
    });
  }
});

if (require.main === module) {
  ensureDirs().then(() => {
    server.listen(PORT, () => {
      console.log(`\n=============================================================`);
      console.log(`  PET-SI UFU • Central de Atas Web (A2-1 Midnight Clean)`);
      console.log(`  http://localhost:${PORT}`);
      console.log(`=============================================================\n`);
    });
  });
}

module.exports = { server, ensureDirs };
