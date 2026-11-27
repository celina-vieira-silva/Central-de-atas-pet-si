const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

function extractDriveFolderId(input) {
  if (!input) return '';
  const trimmed = String(input).trim();
  const urlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (urlMatch) return urlMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch) return idParamMatch[1];
  return trimmed;
}

function resolveGdriveExecutable() {
  return 'gdrive';
}

function formatFriendlyDriveError(err) {
  const msg = String(err?.stderr || err?.message || err || '');
  if (/no credentials found|GCLI_ACCESS_TOKEN|auth login/i.test(msg)) {
    return 'Conta do Google Drive ainda não autenticada neste terminal. Use o modo local ou autentique o Google Drive nas Configurações.';
  }
  return msg.replace(/^Command failed:.*?gdrive(?:\.cmd|\.exe)?\s+/i, 'Erro no Google Drive: ').trim();
}

/**
 * Executa um comando do CLI `gdrive` no Windows escapando argumentos com espaços/acentos com segurança.
 */
async function runGdriveCommand(args = [], timeoutMs = 90000) {
  const exe = resolveGdriveExecutable();

  try {
    let stdout;
    let stderr;

    if (process.platform === 'win32') {
      // Monta linha de comando com aspas seguras para evitar falha em caminhos com espaços ou acentos no cmd.exe
      const quotedArgs = args.map((arg) => {
        const s = String(arg);
        if (/[\s"&|<>^()]/.test(s)) {
          return `"${s.replace(/"/g, '\\"')}"`;
        }
        return s;
      });
      const fullCmd = `${exe} ${quotedArgs.join(' ')}`;
      const res = await execFileAsync('cmd.exe', ['/d', '/s', '/c', fullCmd], {
        timeout: timeoutMs,
        maxBuffer: 20 * 1024 * 1024,
        env: process.env,
        windowsVerbatimArguments: true
      });
      stdout = res.stdout;
      stderr = res.stderr;
    } else {
      const res = await execFileAsync(exe, args, {
        timeout: timeoutMs,
        maxBuffer: 20 * 1024 * 1024,
        env: process.env
      });
      stdout = res.stdout;
      stderr = res.stderr;
    }

    return { stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() };
  } catch (err) {
    throw new Error(formatFriendlyDriveError(err));
  }
}

async function checkDriveStatus() {
  try {
    const { stdout } = await runGdriveCommand(['--version'], 10000);
    return {
      connected: true,
      version: stdout || 'gdrive OAuth2 ativo',
      executable: resolveGdriveExecutable()
    };
  } catch (err) {
    return {
      connected: false,
      error: err.message
    };
  }
}

async function listFolderFiles(folderId) {
  const cleanId = extractDriveFolderId(folderId);
  if (!cleanId) return [];
  const { stdout } = await runGdriveCommand(['readonly', 'ls', cleanId, '--max', '200', '--json']);
  const items = JSON.parse(stdout || '[]');
  return Array.isArray(items) ? items : [];
}

async function listSubfolders(parentFolderId) {
  const cleanId = extractDriveFolderId(parentFolderId);
  if (cleanId) {
    const items = await listFolderFiles(cleanId);
    return items.filter((i) => i.mimeType === 'application/vnd.google-apps.folder');
  }
  const { stdout } = await runGdriveCommand(['readonly', 'search', '--name-contains', 'Atas', '--json']);
  const items = JSON.parse(stdout || '[]');
  return items.filter((i) => i.mimeType === 'application/vnd.google-apps.folder');
}

async function discoverDriveFolders() {
  const { stdout } = await runGdriveCommand(['readonly', 'search', '--name-contains', 'Atas', '--json']);
  const results = JSON.parse(stdout || '[]');

  const rootFolder = results.find(
    (item) =>
      item.mimeType === 'application/vnd.google-apps.folder' &&
      /atas\s+de\s+reuni[õo]es/i.test(item.name)
  );

  let inputFolder = null;
  let outputFolder = results.find(
    (item) =>
      item.mimeType === 'application/vnd.google-apps.folder' &&
      /atas\s+prontas/i.test(item.name)
  );

  let siblingFolders = [];

  if (rootFolder) {
    const children = await listFolderFiles(rootFolder.id);
    siblingFolders = children.filter((c) => c.mimeType === 'application/vnd.google-apps.folder');

    if (!outputFolder) {
      outputFolder = siblingFolders.find((f) => /atas\s+prontas/i.test(f.name)) || null;
    }
    inputFolder = siblingFolders.find((f) => /[áa]udios|brutos|origem/i.test(f.name)) || null;
  }

  return {
    rootFolderId: rootFolder?.id || '',
    rootFolderName: rootFolder?.name || 'Atas de Reuniões',
    inputFolderId: inputFolder?.id || '',
    inputFolderName: inputFolder?.name || 'Áudios',
    outputFolderId: outputFolder?.id || '',
    outputFolderName: outputFolder?.name || 'Atas Prontas',
    subfolders: siblingFolders
  };
}

/**
 * Baixa ou exporta um arquivo do Google Drive para uma pasta temporária FORA do OneDrive
 * usando um nome técnico ASCII baseado exclusivamente no ID único do arquivo (`drive_<FILE_ID>.ext`).
 * Isso elimina 100% dos erros de acentuação no Windows, travamentos EBUSY do OneDrive e mistura de arquivos!
 */
async function downloadOrExportDriveFile(fileId, fileName, mimeType) {
  if (!fileId) {
    throw new Error('ID do arquivo do Google Drive não informado.');
  }

  const safeTempDir = path.join(os.tmpdir(), 'petsi-atas-media');
  await fsp.mkdir(safeTempDir, { recursive: true });

  const cleanFileId = String(fileId).replace(/[^a-zA-Z0-9_-]/g, '');

  if (mimeType === 'application/vnd.google-apps.document') {
    const outPath = path.join(safeTempDir, `drive_${cleanFileId}.md`);
    if (fs.existsSync(outPath)) {
      await fsp.unlink(outPath).catch(() => {});
    }
    await runGdriveCommand(['readonly', 'export', cleanFileId, outPath, '--format', 'md'], 90000);
    if (!fs.existsSync(outPath)) {
      throw new Error(`Não foi possível exportar o Google Doc (${fileName}).`);
    }
    return outPath;
  }

  const extMatch = String(fileName || '').match(/(\.[a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '.m4a';
  const outPath = path.join(safeTempDir, `drive_${cleanFileId}${ext}`);

  // Se o arquivo com este exato fileId já foi baixado integralmente (> 10 KB), reutiliza sem risco de EBUSY
  if (fs.existsSync(outPath)) {
    const stat = await fsp.stat(outPath);
    if (stat.size > 10240) {
      return outPath;
    }
    await fsp.unlink(outPath).catch(() => {});
  }

  await runGdriveCommand(['readonly', 'download', cleanFileId, '--out', outPath], 180000);

  if (!fs.existsSync(outPath) || (await fsp.stat(outPath)).size === 0) {
    throw new Error(`O download do arquivo "${fileName}" falhou ou veio vazio.`);
  }

  return outPath;
}

async function uploadFileToDriveFolder(localFilePath, targetFolderId, desiredFileName) {
  const cleanFolderId = extractDriveFolderId(targetFolderId);
  if (!cleanFolderId) {
    throw new Error('ID da pasta de destino no Google Drive não configurado.');
  }

  const safeTempDir = path.join(os.tmpdir(), 'petsi-atas-upload');
  await fsp.mkdir(safeTempDir, { recursive: true });
  const namedFilePath = path.join(safeTempDir, desiredFileName);
  await fsp.copyFile(localFilePath, namedFilePath);

  try {
    const existingFiles = await listFolderFiles(cleanFolderId);
    const existing = existingFiles.find(
      (f) => String(f.name || '').trim().toLowerCase() === String(desiredFileName).trim().toLowerCase()
    );

    if (existing && existing.id) {
      const { stdout } = await runGdriveCommand(['mutate', 'update', existing.id, namedFilePath], 90000);
      return {
        action: 'updated',
        fileId: existing.id,
        fileName: desiredFileName,
        rawOutput: stdout,
        webUrl: `https://drive.google.com/file/d/${existing.id}/view`
      };
    }

    const { stdout } = await runGdriveCommand([
      'mutate',
      'upload',
      namedFilePath,
      '--parent',
      cleanFolderId
    ], 90000);

    return {
      action: 'uploaded',
      fileName: desiredFileName,
      rawOutput: stdout,
      folderUrl: `https://drive.google.com/drive/folders/${cleanFolderId}`
    };
  } finally {
    await fsp.unlink(namedFilePath).catch(() => {});
  }
}

async function renameDriveFile(fileId, newName) {
  if (!fileId || !newName) return null;
  const { stdout } = await runGdriveCommand(['mutate', 'rename', fileId, newName], 30000);
  return { fileId, newName, rawOutput: stdout };
}

module.exports = {
  extractDriveFolderId,
  checkDriveStatus,
  discoverDriveFolders,
  listFolderFiles,
  listSubfolders,
  downloadOrExportDriveFile,
  uploadFileToDriveFolder,
  renameDriveFile
};
