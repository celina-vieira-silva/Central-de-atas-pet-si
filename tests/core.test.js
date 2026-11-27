const test = require('node:test');
const assert = require('node:assert/strict');

const {
  extractDateFromName,
  detectPartNumber,
  formatAtaPdfFilename,
  formatRawInputFilename,
  buildDriveMeetingQueue,
  sortMarkdownDeliverables
} = require('../src/utils/namingUtils');

const { extractDriveFolderId } = require('../src/services/driveService');
const { markdownToAtaHtmlBody, buildFullAtaHtml } = require('../src/services/pdfService');

test('extractDateFromName parses short, full, and ISO date formats', () => {
  assert.equal(extractDateFromName('27.07 PET.m4a', '2026').displayDate, '27/07/2026');
  assert.equal(extractDateFromName('08.1 - 15/10/2026 - Áudio Reunião PET (Parte 1).m4a', '2026').fileDate, '15-10-2026');
  assert.equal(extractDateFromName('2026-08-03_reuniao.mp3', '2026').isoDate, '2026-08-03');
  assert.equal(extractDateFromName('sem_data_arquivo.m4a', '2026'), null);
});

test('detectPartNumber identifies multi-part meeting audio files', () => {
  assert.equal(detectPartNumber('08.1 - 15_10_2026 (Parte 1).m4a'), 1);
  assert.equal(detectPartNumber('Reuniao 2a parte.mp3'), 2);
  assert.equal(detectPartNumber('23.11.m4a'), null);
});

test('formatAtaPdfFilename and formatRawInputFilename follow standardized naming conventions', () => {
  assert.equal(
    formatAtaPdfFilename(3, '17/08/2026', '2026'),
    '03 - Ata de Reunião (17-08-2026).pdf'
  );
  assert.equal(
    formatRawInputFilename(2, '03/08/2026', 'gravacao.webm', null, '2026'),
    '02 - Áudio Reunião (03-08-2026).webm'
  );
  assert.equal(
    formatRawInputFilename(7, '28/09/2026', 'audio.m4a', 1, '2026'),
    '07 - Áudio Reunião (28-09-2026) - Parte 1.m4a'
  );
});

test('buildDriveMeetingQueue groups multi-part files by date and computes chronological sequence', () => {
  const rawFiles = [
    { id: 'f3', name: '28.09 Parte 2.m4a' },
    { id: 'f1', name: '27.07 PET.m4a' },
    { id: 'f2', name: '28.09 Parte 1.m4a' }
  ];
  const finishedFiles = [
    { id: 'pdf1', name: '01 - Ata de Reunião (27-07-2026).pdf' }
  ];

  const queue = buildDriveMeetingQueue(rawFiles, finishedFiles, '2026');
  assert.equal(queue.length, 2);
  assert.equal(queue[0].sequenceFormatted, '01');
  assert.equal(queue[0].status, 'completed');
  assert.equal(queue[1].sequenceFormatted, '02');
  assert.equal(queue[1].status, 'new');
  assert.equal(queue[1].isMultiPart, true);
  assert.deepEqual(queue[1].files.map((f) => f.id), ['f2', 'f3']);
});

test('sortMarkdownDeliverables sorts Section 2 bullets in pt-BR alphabetical order', () => {
  const md = `# ATA DE REUNIÃO – 27/07/2026

## 1. Pautas e Discussões
* **Item:** Teste

---

## 2. Anexos, Tarefas e Entregas Cobradas

Abaixo constam as tarefas:

* **Revisão de Edital:** Conferir datas.
* **Acompanhamento de Redes:** Responder mensagens.
* **Divulgação de Evento:** Publicar arte.
`;

  const sorted = sortMarkdownDeliverables(md);
  const idxA = sorted.indexOf('Acompanhamento de Redes');
  const idxD = sorted.indexOf('Divulgação de Evento');
  const idxR = sorted.indexOf('Revisão de Edital');
  assert.ok(idxA < idxD && idxD < idxR);
});

test('extractDriveFolderId extracts folder ID from full Google Drive URLs or raw IDs', () => {
  assert.equal(
    extractDriveFolderId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt?usp=sharing'),
    '1AbCdEfGhIjKlMnOpQrSt'
  );
  assert.equal(extractDriveFolderId('1AbCdEfGhIjKlMnOpQrSt'), '1AbCdEfGhIjKlMnOpQrSt');
});

test('pdfService renders semantic HTML body and institutional A4 template', () => {
  const body = markdownToAtaHtmlBody('# ATA DE REUNIÃO – 27/07/2026\n## 1. Pautas\n* **Tema:** Detalhe');
  assert.match(body, /<h1 class="ata-doc-title">ATA DE REUNIÃO – 27\/07\/2026<\/h1>/);
  assert.match(body, /<strong>Tema:<\/strong>/);

  const fullHtml = buildFullAtaHtml({
    htmlBody: body,
    options: { showInstitutionalHeader: true }
  });
  assert.match(fullHtml, /class="inst-header"/);
  assert.match(fullHtml, /size:\s*A4/);
});
