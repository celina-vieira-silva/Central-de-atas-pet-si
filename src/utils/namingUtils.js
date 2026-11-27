/**
 * Utilitários de padronização de nomes, datas, agrupamento de partes e ordenação alfabética
 * Padrão PET-SI UFU: "NN - Ata de Reunião (DD-MM-AAAA).pdf"
 */

/**
 * Extrai a data de reunião (DD/MM/AAAA e DD-MM-AAAA) a partir do nome de um arquivo ou texto.
 * Exemplos suportados:
 * - "27.07 PET.m4a" -> 27/07/2026
 * - "01 - Ata de Reunião (27-07-2026).pdf" -> 27/07/2026
 * - "Reuniao 03_08_2026 Parte 1.mp3" -> 03/08/2026
 * - "2026-08-10.m4a" -> 10/08/2026
 */
function extractDateFromName(filename, defaultYear = new Date().getFullYear().toString()) {
  if (!filename) return null;
  const base = String(filename);

  // 1. Formato ISO AAAA-MM-DD (usa fronteira não-numérica para aceitar sufixos com "_")
  const isoMatch = base.match(/(?:^|[^\d])(20\d{2})[-._](0[1-9]|1[0-2])[-._](0[1-9]|[12]\d|3[01])(?:[^\d]|$)/);
  if (isoMatch) {
    const [, yyyy, mm, dd] = isoMatch;
    return formatExtractedDate(dd, mm, yyyy);
  }

  // 2. Formato completo DD-MM-AAAA, DD.MM.AAAA ou DD_MM_AAAA
  const fullMatch = base.match(/(?:^|[^\d])(0[1-9]|[12]\d|3[01])[-._/](0[1-9]|1[0-2])[-._/](20\d{2}|\d{2})(?:[^\d]|$)/);
  if (fullMatch) {
    let [, dd, mm, yyyy] = fullMatch;
    if (yyyy.length === 2) yyyy = `20${yyyy}`;
    return formatExtractedDate(dd, mm, yyyy);
  }

  // 3. Formato curto DD.MM ou DD-MM ou DD_MM (sem ano explícito)
  const shortMatch = base.match(/(?:^|[^\d])(0[1-9]|[12]\d|3[01])[-._](0[1-9]|1[0-2])(?:[^\d]|$)/);
  if (shortMatch) {
    const [, dd, mm] = shortMatch;
    return formatExtractedDate(dd, mm, defaultYear);
  }

  return null;
}

function formatExtractedDate(dd, mm, yyyy) {
  const day = String(dd).padStart(2, '0');
  const month = String(mm).padStart(2, '0');
  const year = String(yyyy);
  return {
    displayDate: `${day}/${month}/${year}`,
    fileDate: `${day}-${month}-${year}`,
    isoDate: `${year}-${month}-${day}`,
    timestamp: new Date(`${year}-${month}-${day}T12:00:00Z`).getTime()
  };
}

/**
 * Converte uma string de data ("DD/MM/AAAA", "DD-MM-AAAA" ou "AAAA-MM-DD") para o objeto de data padronizado.
 */
function parseDateInput(dateStr, defaultYear = new Date().getFullYear().toString()) {
  if (!dateStr) return null;
  const trimmed = String(dateStr).trim();
  const extracted = extractDateFromName(trimmed, defaultYear);
  if (extracted) return extracted;
  return null;
}

/**
 * Detecta se o nome do arquivo indica uma parte específica da reunião (ex: "Parte 1", "2a parte", "pt 2").
 */
function detectPartNumber(filename) {
  if (!filename) return null;
  const str = String(filename).toLowerCase();

  if (/\b(?:parte|pt|p)\s*[-._]?\s*1\b/.test(str) || /\b(?:1[aªº]?\s*parte|primeira\s*parte)\b/.test(str)) {
    return 1;
  }
  if (/\b(?:parte|pt|p)\s*[-._]?\s*2\b/.test(str) || /\b(?:2[aªº]?\s*parte|segunda\s*parte)\b/.test(str)) {
    return 2;
  }
  if (/\b(?:parte|pt|p)\s*[-._]?\s*3\b/.test(str) || /\b(?:3[aªº]?\s*parte|terceira\s*parte)\b/.test(str)) {
    return 3;
  }
  return null;
}

/**
 * Analisa um nome de arquivo na pasta "Atas Prontas" (ex: "01 - Ata de Reunião (27-07-2026).pdf").
 */
function parseFinishedAtaFilename(filename, defaultYear = '2026') {
  if (!filename) return null;
  const numMatch = String(filename).match(/^\s*(\d{1,3})\s*[-–]/);
  const number = numMatch ? parseInt(numMatch[1], 10) : null;
  const dateInfo = extractDateFromName(filename, defaultYear);
  return {
    filename,
    number,
    dateInfo
  };
}

/**
 * Formata o nome oficial do PDF final da ata: "NN - Ata de Reunião (DD-MM-AAAA).pdf"
 */
function formatAtaPdfFilename(sequenceNumber, dateInput, defaultYear = '2026') {
  const numStr = String(sequenceNumber || 1).padStart(2, '0');
  const dateObj = typeof dateInput === 'object' && dateInput?.fileDate
    ? dateInput
    : parseDateInput(dateInput, defaultYear) || formatExtractedDate('01', '01', defaultYear);

  return `${numStr} - Ata de Reunião (${dateObj.fileDate}).pdf`;
}

/**
 * Formata o nome padronizado para o arquivo bruto na pasta de origem do Drive.
 * Ex: "01 - Áudio Reunião (27-07-2026).m4a" ou "02 - Áudio Reunião (03-08-2026) - Parte 1.m4a"
 */
function formatRawInputFilename(sequenceNumber, dateInput, originalFilename, partNumber = null, defaultYear = '2026') {
  const numStr = String(sequenceNumber || 1).padStart(2, '0');
  const dateObj = typeof dateInput === 'object' && dateInput?.fileDate
    ? dateInput
    : parseDateInput(dateInput, defaultYear) || formatExtractedDate('01', '01', defaultYear);

  const extMatch = String(originalFilename || '').match(/(\.[a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';

  const isAudio = ['.m4a', '.mp3', '.wav', '.ogg', '.aac', '.webm'].includes(ext);
  const isPdf = ext === '.pdf';
  const kindLabel = isAudio ? 'Áudio Reunião' : isPdf ? 'Documento Reunião' : 'Transcrição Reunião';
  const partSuffix = partNumber ? ` - Parte ${partNumber}` : '';

  return `${numStr} - ${kindLabel} (${dateObj.fileDate})${partSuffix}${ext}`;
}

/**
 * Agrupa arquivos da pasta de entrada por data da reunião (unificando 1ª e 2ª parte da mesma data)
 * e cruza com as atas existentes na pasta "Atas Prontas" para calcular a ordem cronológica e o número NN.
 */
function buildDriveMeetingQueue(rawFiles = [], finishedFiles = [], defaultYear = '2026') {
  // 1. Mapear atas já prontas
  const parsedFinished = finishedFiles.map((f) => {
    const info = parseFinishedAtaFilename(f.name, defaultYear);
    return {
      ...f,
      sequenceNumber: info?.number || null,
      dateInfo: info?.dateInfo || null
    };
  });

  const finishedByIsoDate = new Map();
  let maxExistingNumber = 0;

  for (const item of parsedFinished) {
    if (item.sequenceNumber && item.sequenceNumber > maxExistingNumber) {
      maxExistingNumber = item.sequenceNumber;
    }
    if (item.dateInfo?.isoDate) {
      finishedByIsoDate.set(item.dateInfo.isoDate, item);
    }
  }

  // 2. Agrupar insumos brutos por data (ou por ID individual quando não houver data identificável)
  const groupsMap = new Map();

  for (const file of rawFiles) {
    const dateInfo = extractDateFromName(file.name, defaultYear);
    const partNumber = detectPartNumber(file.name);
    const groupKey = dateInfo ? `date:${dateInfo.isoDate}` : `file:${file.id || file.name}`;

    if (!groupsMap.has(groupKey)) {
      groupsMap.set(groupKey, {
        groupKey,
        dateInfo,
        files: []
      });
    }

    groupsMap.get(groupKey).files.push({
      ...file,
      partNumber
    });
  }

  // 3. Ordenar arquivos internos de cada grupo (Parte 1 antes de Parte 2)
  const groups = Array.from(groupsMap.values()).map((group) => {
    group.files.sort((a, b) => {
      if (a.partNumber && b.partNumber) return a.partNumber - b.partNumber;
      return String(a.name).localeCompare(String(b.name), 'pt-BR');
    });

    const existingAta = group.dateInfo?.isoDate
      ? finishedByIsoDate.get(group.dateInfo.isoDate) || null
      : null;

    return {
      ...group,
      status: existingAta ? 'completed' : 'new',
      existingAta
    };
  });

  // 4. Ordenar todos os grupos cronologicamente (data mais antiga primeiro)
  groups.sort((a, b) => {
    const tA = a.dateInfo?.timestamp || Number.MAX_SAFE_INTEGER;
    const tB = b.dateInfo?.timestamp || Number.MAX_SAFE_INTEGER;
    if (tA !== tB) return tA - tB;
    return String(a.files[0]?.name || '').localeCompare(String(b.files[0]?.name || ''), 'pt-BR');
  });

  // 5. Atribuir numeração sequencial NN
  // Se já existe ata pronta para aquela data, preserva o NN dela; para as novas, atribui sequencialmente em ordem cronológica
  let nextNumber = maxExistingNumber + 1;

  // Caso não haja nenhuma ata numerada ainda, numera tudo a partir de 01 em ordem cronológica
  const hasAnyNumbered = parsedFinished.some((f) => f.sequenceNumber !== null);

  return groups.map((group, idx) => {
    let assignedNumber;
    if (group.existingAta?.sequenceNumber) {
      assignedNumber = group.existingAta.sequenceNumber;
    } else if (!hasAnyNumbered) {
      assignedNumber = idx + 1;
    } else {
      assignedNumber = nextNumber++;
    }

    const suggestedPdfName = group.dateInfo
      ? formatAtaPdfFilename(assignedNumber, group.dateInfo, defaultYear)
      : `${String(assignedNumber).padStart(2, '0')} - Ata de Reunião (DD-MM-${defaultYear}).pdf`;

    return {
      ...group,
      sequenceNumber: assignedNumber,
      sequenceFormatted: String(assignedNumber).padStart(2, '0'),
      suggestedPdfName,
      isMultiPart: group.files.length > 1
    };
  });
}

/**
 * Ordena em ordem alfabética estrita (A-Z, pt-BR) a lista de entregas individuais
 * ou a Seção 2 de um documento Markdown de Ata do PET-SI.
 */
function sortDeliverablesList(deliverables = []) {
  return [...deliverables]
    .filter((item) => item && (item.member || item.task))
    .sort((a, b) => {
      const nameA = String(a.member || '').trim();
      const nameB = String(b.member || '').trim();
      return nameA.localeCompare(nameB, 'pt-BR', { sensitivity: 'base' });
    });
}

/**
 * Recebe o texto Markdown completo da ata e garante que os bullets da Seção 2
 * ("## 2. Anexos e Entregas Individuais Cobradas") estejam em ordem alfabética pelo nome em negrito.
 */
function sortMarkdownDeliverables(markdownText) {
  if (!markdownText) return '';
  const section2Regex = /(##\s*2\.[^\r\n]*[\s\S]*$)/i;
  const match = markdownText.match(section2Regex);
  if (!match) return markdownText;

  const beforeSection2 = markdownText.slice(0, match.index);
  const section2Content = match[1];
  const lines = section2Content.split(/\r?\n/);

  const headerLines = [];
  const bulletBlocks = [];
  let currentBlock = null;

  for (const line of lines) {
    if (/^\s*[*+-]\s+\*\*/.test(line)) {
      if (currentBlock) bulletBlocks.push(currentBlock);
      const nameMatch = line.match(/^\s*[*+-]\s+\*\*([^*]+)\*\*/);
      const sortKey = nameMatch ? nameMatch[1].replace(/:$/, '').trim() : line.trim();
      currentBlock = {
        sortKey,
        lines: [line]
      };
    } else if (currentBlock && (/^\s{2,}[*+-]/.test(line) || /^\s{2,}\S/.test(line))) {
      currentBlock.lines.push(line);
    } else {
      if (currentBlock) {
        bulletBlocks.push(currentBlock);
        currentBlock = null;
      }
      headerLines.push(line);
    }
  }
  if (currentBlock) bulletBlocks.push(currentBlock);

  if (bulletBlocks.length <= 1) return markdownText;

  bulletBlocks.sort((a, b) => a.sortKey.localeCompare(b.sortKey, 'pt-BR', { sensitivity: 'base' }));

  // Remove linhas vazias extras no final do cabeçalho da seção 2
  while (headerLines.length > 0 && headerLines[headerLines.length - 1].trim() === '') {
    headerLines.pop();
  }

  const sortedBulletsText = bulletBlocks.map((b) => b.lines.join('\n')).join('\n');
  return `${beforeSection2}${headerLines.join('\n')}\n\n${sortedBulletsText}\n`;
}

module.exports = {
  extractDateFromName,
  parseDateInput,
  detectPartNumber,
  parseFinishedAtaFilename,
  formatAtaPdfFilename,
  formatRawInputFilename,
  buildDriveMeetingQueue,
  sortDeliverablesList,
  sortMarkdownDeliverables
};
