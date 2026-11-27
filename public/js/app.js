/**
 * PET-SI UFU • Central de Atas (A2-1 Midnight Clean)
 * Controla as 3 Telas (Capa, Estúdio 3 Colunas e Configurações do Drive/IA),
 * o Gravador de Áudio Nativo (MediaRecorder + Web Audio API), o Mini Editor A4 Livre e o Drive Sync.
 */

const state = {
  config: {},
  attachedFiles: [], // [{ id, name, localPath, partNumber, fromDrive }]
  lastTranscription: '',
  driveQueue: [],
  driveSubfolders: [],
  selectedQueueIndex: null,
  selectedMemberForTask: null,
  pwaDeferredPrompt: null,
  recorder: {
    mediaRecorder: null,
    audioChunks: [],
    recordedBlob: null,
    audioContext: null,
    analyser: null,
    animFrame: null,
    timerInterval: null,
    elapsedSeconds: 0,
    isRecording: false,
    isPaused: false
  }
};

const INITIAL_A4_HTML = `<h1 class="ata-doc-title">ATA DE REUNIÃO – DD/MM/AAAA</h1>
<h2>1. Pautas e Discussões</h2>
<h3>1.1. Planejamento Semanal e Alinhamento de Projetos</h3>
<p>A reunião foi iniciada com a revisão do cronograma das atividades de ensino, pesquisa e extensão do grupo, alinhando prazos e prioridades para o período.</p>
<ul>
  <li><strong>Acompanhamento de Projetos:</strong> <mark class="hl-yellow" style="background-color:#FEF08A">Revisão do status das entregas técnicas</mark> e definição dos próximos marcos operacionais com a equipe.</li>
  <li><strong>Padronização Documental:</strong> <mark class="hl-lilac" style="background-color:#E0E7FF">Validação do fluxo automatizado de atas e áudios</mark> sincronizados entre as pastas de origem e destino no Google Drive.</li>
</ul>
<hr>
<h2>2. Anexos, Tarefas e Entregas Cobradas</h2>
<p>Abaixo constam as tarefas, encaminhamentos e demandas cobradas na reunião:</p>
<ul id="deliverablesList">
  <li><strong>Atualização do Cronograma de Atividades:</strong> Consolidar datas e responsáveis pelos próximos plantões e oficinas técnicas.</li>
  <li><strong>Divulgação Institucional:</strong> Preparar material de comunicação para os canais oficiais do grupo.</li>
  <li><strong>Revisão de Documentação Pendente:</strong> Conferir formulários e relatórios acadêmicos antes do prazo de submissão.</li>
</ul>`;

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4800);
}

// Navegação entre as 3 Telas (cover | studio | config)
function showScreen(screenName) {
  document.querySelectorAll('.screen').forEach((s) => {
    s.classList.toggle('active', s.id === `screen-${screenName}`);
  });
}

// =========================================================================
// NOMENCLATURA AUTOMÁTICA & SINCRONIZAÇÃO COM O TÍTULO DA ATA
// =========================================================================
function updateNomenclaturePreviews() {
  const seq = String(document.getElementById('studioSeqInput').value || 1).padStart(2, '0');
  const displayDate = document.getElementById('studioDateInput').value.trim() || '27/07/2026';
  const fileDate = displayDate.replace(/\//g, '-');

  document.getElementById('previewPdfName').textContent = `${seq} - Ata de Reunião (${fileDate}).pdf`;

  const firstAttached = state.attachedFiles[0];
  let ext = '.m4a';
  if (firstAttached?.name) {
    const m = firstAttached.name.match(/(\.[a-zA-Z0-9]+)$/);
    if (m) ext = m[1].toLowerCase();
  }
  document.getElementById('previewRawName').textContent = `${seq} - Áudio Reunião (${fileDate})${ext}`;

  // Atualiza também o H1 dentro da folha A4 se existir
  const editor = document.getElementById('a4RichEditor');
  const h1 = editor.querySelector('h1, .ata-doc-title');
  if (h1) {
    h1.textContent = `ATA DE REUNIÃO – ${displayDate}`;
  }
}

// =========================================================================
// MINI EDITOR A4 LIVRE (RICH-TEXT, MARCA-TEXTO, CHIPS E ORDEM A-Z)
// =========================================================================
function applyRichCommand(cmd, value = null) {
  const editor = document.getElementById('a4RichEditor');
  editor.focus();
  document.execCommand(cmd, false, value);
  refreshMemberChipsStatus();
}

function applyHighlightColor(hexColor) {
  const editor = document.getElementById('a4RichEditor');
  editor.focus();
  document.execCommand('hiliteColor', false, hexColor);
}

/**
 * Encontra a lista <ul> da Seção 2 ("2. Anexos e Entregas Individuais Cobradas") dentro do Mini Editor A4
 * e ordena todos os seus itens <li> em ordem alfabética estrita (A-Z, pt-BR) pelo nome do petiano.
 */
function sortDeliverablesInRichEditor(showMsg = true) {
  const editor = document.getElementById('a4RichEditor');
  const headings = Array.from(editor.querySelectorAll('h2, h3'));
  const sec2Heading = headings.find((h) => /2\.|entregas|anexos/i.test(h.textContent));

  let targetUl = editor.querySelector('#deliverablesList');
  if (!targetUl && sec2Heading) {
    let sibling = sec2Heading.nextElementSibling;
    while (sibling) {
      if (sibling.tagName === 'UL') {
        targetUl = sibling;
        break;
      }
      sibling = sibling.nextElementSibling;
    }
  }
  if (!targetUl) {
    const allUls = editor.querySelectorAll('ul');
    targetUl = allUls[allUls.length - 1];
  }

  if (!targetUl) return;

  const items = Array.from(targetUl.querySelectorAll(':scope > li'));
  if (items.length <= 1) return;

  items.sort((a, b) => {
    const strongA = a.querySelector('strong, b');
    const strongB = b.querySelector('strong, b');
    const keyA = (strongA ? strongA.textContent : a.textContent).replace(/[:–—-]/g, '').trim();
    const keyB = (strongB ? strongB.textContent : b.textContent).replace(/[:–—-]/g, '').trim();
    return keyA.localeCompare(keyB, 'pt-BR', { sensitivity: 'base' });
  });

  targetUl.innerHTML = '';
  for (const li of items) {
    targetUl.appendChild(li);
  }

  refreshMemberChipsStatus();
  if (showMsg) {
    showToast('Entregas individuais da Seção 2 ordenadas em ordem alfabética (A-Z)!', 'success');
  }
}

/**
 * Insere uma nova cobrança individual para um Petiano na Seção 2 e já ordena de A a Z.
 */
function insertDeliverableForMember(memberName, taskText) {
  const editor = document.getElementById('a4RichEditor');
  const headings = Array.from(editor.querySelectorAll('h2, h3'));
  const sec2Heading = headings.find((h) => /2\.|entregas|tarefas|anexos/i.test(h.textContent));

  let targetUl = editor.querySelector('#deliverablesList');
  if (!targetUl && sec2Heading) {
    let sibling = sec2Heading.nextElementSibling;
    while (sibling) {
      if (sibling.tagName === 'UL') {
        targetUl = sibling;
        break;
      }
      sibling = sibling.nextElementSibling;
    }
  }
  if (!targetUl) {
    const allUls = editor.querySelectorAll('ul');
    targetUl = allUls[allUls.length - 1];
  }

  if (!targetUl) {
    targetUl = document.createElement('ul');
    targetUl.id = 'deliverablesList';
    editor.appendChild(targetUl);
  }

  const li = document.createElement('li');
  const colonIdx = taskText.indexOf(':');
  if (colonIdx > 1 && colonIdx < 45) {
    const taskTitle = taskText.slice(0, colonIdx).trim();
    const taskDesc = taskText.slice(colonIdx + 1).trim();
    li.innerHTML = `<strong>${taskTitle}:</strong> ${taskDesc}${memberName && memberName !== 'Tarefa Geral' ? ` (Responsável: ${memberName})` : ''}`;
  } else {
    li.innerHTML = `<strong>${taskText}:</strong> Providenciar demanda acordada em reunião${memberName && memberName !== 'Tarefa Geral' ? ` (Responsável: ${memberName})` : ''}.`;
  }
  targetUl.appendChild(li);

  sortDeliverablesInRichEditor(false);
  showToast('Tarefa adicionada na Seção 2!', 'success');
}

/**
 * Renderiza os chips de Petianos na Coluna 3 e destaca com "✓" aqueles que já possuem entrega na folha A4.
 */
function refreshMemberChipsStatus() {
  const container = document.getElementById('membersChipsContainer');
  const editorText = (document.getElementById('a4RichEditor')?.innerText || '').toLowerCase();
  const members = state.config.members || [];

  container.innerHTML = members
    .map((name) => {
      const escaped = name.toLowerCase();
      const isPresent = editorText.includes(`${escaped}:`) || editorText.includes(`${escaped} e `) || editorText.includes(`e ${escaped}:`);
      return `<button type="button" class="member-chip ${isPresent ? 'active' : ''}" data-member="${name}">
        ${isPresent ? '✓' : '+'} ${name}
      </button>`;
    })
    .join('');

  container.querySelectorAll('.member-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const member = btn.dataset.member;
      state.selectedMemberForTask = member;
      document.getElementById('selectedMemberLabel').textContent = member;
      const box = document.getElementById('quickMemberPrompt');
      box.classList.remove('hidden');
      const input = document.getElementById('quickMemberTaskInput');
      input.value = '';
      input.focus();
    });
  });
}

// =========================================================================
// GRAVADOR NATIVO DE REUNIÃO (MEDIARECORDER + WEB AUDIO WAVEFORM)
// =========================================================================
function formatTimerSeconds(totalSec) {
  const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

function animateLiveWaveform() {
  const rec = state.recorder;
  if (!rec.isRecording || rec.isPaused || !rec.analyser) return;

  const bars = document.querySelectorAll('#waveformContainer .wave-bar');
  const dataArray = new Uint8Array(rec.analyser.frequencyBinCount);
  rec.analyser.getByteFrequencyData(dataArray);

  bars.forEach((bar, idx) => {
    const val = dataArray[idx * 2] || 20;
    const height = Math.max(6, Math.min(26, Math.round((val / 255) * 26)));
    bar.style.height = `${height}px`;
    bar.classList.toggle('active', height > 12);
  });

  rec.animFrame = requestAnimationFrame(animateLiveWaveform);
}

async function handleToggleRecording() {
  const rec = state.recorder;
  const toggleBtn = document.getElementById('recToggleBtn');
  const toggleText = document.getElementById('recToggleText');
  const pauseBtn = document.getElementById('recPauseBtn');
  const saveBtn = document.getElementById('recSaveOriginalBtn');

  if (!rec.isRecording) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      rec.audioChunks = [];
      rec.recordedBlob = null;

      rec.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const source = rec.audioContext.createMediaStreamSource(stream);
      rec.analyser = rec.audioContext.createAnalyser();
      rec.analyser.fftSize = 64;
      source.connect(rec.analyser);

      rec.mediaRecorder = new MediaRecorder(stream);
      rec.mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) rec.audioChunks.push(e.data);
      };
      rec.mediaRecorder.onstop = () => {
        rec.recordedBlob = new Blob(rec.audioChunks, { type: rec.mediaRecorder.mimeType || 'audio/webm' });
        stream.getTracks().forEach((t) => t.stop());
        saveBtn.disabled = false;
        showToast('Gravação finalizada! Clique em "Salvar Áudio Original" para arquivar no Drive e gerar o rascunho.', 'success');
      };

      rec.mediaRecorder.start(500);
      rec.isRecording = true;
      rec.isPaused = false;
      rec.elapsedSeconds = 0;
      document.getElementById('recTimer').textContent = '00:00:00';

      rec.timerInterval = setInterval(() => {
        if (!rec.isPaused) {
          rec.elapsedSeconds++;
          document.getElementById('recTimer').textContent = formatTimerSeconds(rec.elapsedSeconds);
        }
      }, 1000);

      toggleBtn.classList.add('recording');
      toggleText.textContent = 'Parar Gravação';
      pauseBtn.disabled = false;
      saveBtn.disabled = true;

      animateLiveWaveform();
      showToast('Gravação da reunião iniciada!', 'info');
    } catch (err) {
      showToast(`Não foi possível acessar o microfone: ${err.message}`, 'error');
    }
  } else {
    clearInterval(rec.timerInterval);
    cancelAnimationFrame(rec.animFrame);
    rec.isRecording = false;
    rec.isPaused = false;
    if (rec.mediaRecorder && rec.mediaRecorder.state !== 'inactive') {
      rec.mediaRecorder.stop();
    }
    if (rec.audioContext) {
      rec.audioContext.close().catch(() => {});
    }
    toggleBtn.classList.remove('recording');
    toggleText.textContent = 'Gravar Reunião';
    pauseBtn.disabled = true;
    pauseBtn.textContent = 'Pausar';
  }
}

function handlePauseResumeRecording() {
  const rec = state.recorder;
  const pauseBtn = document.getElementById('recPauseBtn');
  if (!rec.isRecording || !rec.mediaRecorder) return;

  if (!rec.isPaused) {
    rec.mediaRecorder.pause();
    rec.isPaused = true;
    pauseBtn.textContent = 'Retomar';
    showToast('Gravação pausada.', 'info');
  } else {
    rec.mediaRecorder.resume();
    rec.isPaused = false;
    pauseBtn.textContent = 'Pausar';
    animateLiveWaveform();
    showToast('Gravação retomada.', 'info');
  }
}

async function handleSaveRecordedAudio() {
  const rec = state.recorder;
  if (!rec.recordedBlob) return;

  const btn = document.getElementById('recSaveOriginalBtn');
  btn.disabled = true;
  const origText = btn.textContent;
  btn.textContent = '⏳ Salvando no Drive...';

  try {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        resolve(res.includes(',') ? res.split(',')[1] : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(rec.recordedBlob);
    });

    const sequenceNumber = Number(document.getElementById('studioSeqInput').value) || 1;
    const meetingDate = document.getElementById('studioDateInput').value.trim() || new Date().toLocaleDateString('pt-BR');

    const res = await fetch('/api/recorder/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sequenceNumber,
        meetingDate,
        extension: '.webm',
        dataBase64: base64
      })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Falha ao salvar áudio');

    state.attachedFiles = [
      {
        name: data.fileName,
        localPath: data.localPath,
        fromDrive: Boolean(data.driveUpload)
      }
    ];
    renderAttachedBanner();
    updateNomenclaturePreviews();

    if (data.driveWarning) {
      showToast(data.driveWarning, 'info');
    } else {
      showToast(`Áudio original salvo e padronizado (${data.fileName})! Gerando rascunho da ata...`, 'success');
    }

    await handleGenerateAiDraft();
    await scanGoogleDrive(false);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = origText;
  }
}

// =========================================================================
// UPLOAD LOCAL & GERAÇÃO DE RASCUNHO COM IA (GEMINI)
// =========================================================================
function renderAttachedBanner() {
  const banner = document.getElementById('attachedFilesBanner');
  if (state.attachedFiles.length === 0) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }
  banner.classList.remove('hidden');
  banner.innerHTML = `<strong>Insumo Ativo:</strong> ${state.attachedFiles.map((f) => f.name).join(' + ')}`;
}

function showAiLoadingOverlay(titleText, initialStageText) {
  const overlay = document.getElementById('aiLoadingOverlay');
  const titleEl = document.getElementById('aiLoadingTitle');
  const stageEl = document.getElementById('aiLoadingStage');
  const timerEl = document.getElementById('aiLoadingTimer');
  const barEl = document.getElementById('aiProgressBar');

  titleEl.textContent = titleText;
  stageEl.textContent = initialStageText;
  barEl.style.width = '20%';
  timerEl.textContent = 'Tempo decorrido: 0s';
  overlay.classList.remove('hidden');

  let sec = 0;
  const intervalId = setInterval(() => {
    sec++;
    timerEl.textContent = `Tempo decorrido: ${sec}s`;
    if (sec === 4) {
      stageEl.textContent = 'Etapa 1/2: Fazendo mapeamento cronológico minuto a minuto de todo o áudio...';
      barEl.style.width = '45%';
    } else if (sec === 14) {
      stageEl.textContent = 'Etapa 2/2: Redigindo todas as Pautas detalhadas (1.1, 1.2, 1.3...) e Tarefas (Seção 2)...';
      barEl.style.width = '82%';
    }
  }, 1000);

  return () => {
    clearInterval(intervalId);
    barEl.style.width = '100%';
    setTimeout(() => {
      overlay.classList.add('hidden');
    }, 220);
  };
}

function showAiStatusBanner({ icon = '✅', message, isInfo = false, showTranscribeBtn = false, showTranscriptViewBtn = false }) {
  const banner = document.getElementById('aiStatusBanner');
  const iconEl = document.getElementById('aiStatusBannerIcon');
  const msgEl = document.getElementById('aiStatusBannerMsg');
  const actionBtn = document.getElementById('aiBannerActionBtn');
  const viewBtn = document.getElementById('aiBannerViewTranscriptBtn');

  banner.classList.toggle('banner-info', isInfo);
  iconEl.textContent = icon;
  msgEl.textContent = message;
  actionBtn.classList.toggle('hidden', !showTranscribeBtn);
  if (viewBtn) viewBtn.classList.toggle('hidden', !showTranscriptViewBtn);
  banner.classList.remove('hidden');
}

function openTranscriptModal() {
  const modal = document.getElementById('transcriptModal');
  const textarea = document.getElementById('transcriptModalTextarea');
  const sub = document.getElementById('transcriptModalSub');

  const filesLabel = state.attachedFiles.length > 0
    ? state.attachedFiles.map((f) => `${f.name}${f.id ? ` [ID: ${f.id.slice(0, 8)}...]` : ''}`).join(' + ')
    : 'Nenhum arquivo ativo';

  sub.textContent = `Origem verificada: ${filesLabel}`;
  textarea.value = state.lastTranscription || '';
  modal.classList.remove('hidden');
}

async function handleLocalFilesUpload(fileList) {
  if (!fileList || fileList.length === 0) return;

  // TRAVA ANTI-MISTURA: Limpa imediatamente qualquer áudio ou transcrição de reunião anterior!
  state.attachedFiles = [];
  state.lastTranscription = '';
  state.selectedQueueIndex = null;
  renderDriveQueueColumn();
  renderAttachedBanner();

  const payload = [];
  for (const file of fileList) {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        resolve(res.includes(',') ? res.split(',')[1] : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    payload.push({ name: file.name, dataBase64: base64 });
  }

  showToast(`Carregando ${payload.length} arquivo(s)...`, 'info');
  try {
    const res = await fetch('/api/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: payload })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Erro no upload');

    state.attachedFiles = data.files.map((f) => ({
      name: f.originalName,
      localPath: f.savedPath,
      fromDrive: false
    }));

    if (data.detectedDate?.displayDate) {
      document.getElementById('studioDateInput').value = data.detectedDate.displayDate;
    }

    const meetingDate = document.getElementById('studioDateInput').value.trim() || 'DD/MM/AAAA';
    document.getElementById('a4RichEditor').innerHTML = `<h1 class="ata-doc-title">ATA DE REUNIÃO – ${meetingDate}</h1><p><em>Arquivo "${state.attachedFiles.map((f) => f.name).join(' + ')}" carregado com sucesso. Clique em <strong>"✨ Gerar Rascunho IA"</strong> para iniciar o Agente 1 (Transcritor) e o Agente 2 (Redator da Ata).</em></p>`;

    renderAttachedBanner();
    updateNomenclaturePreviews();
    showAiStatusBanner({
      icon: '🎙️',
      message: `Arquivo "${state.attachedFiles.map((f) => f.name).join(' + ')}" pronto! Clique ao lado para transcrever.`,
      isInfo: true,
      showTranscribeBtn: true,
      showTranscriptViewBtn: false
    });
    showToast('Arquivo carregado! Clique em "✨ Transcrever Agora com IA".', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleGenerateAiDraft(useExistingTranscript = false) {
  const btn = document.getElementById('runAiDraftBtn');
  const meetingDate = document.getElementById('studioDateInput').value.trim() || '27/07/2026';
  const filePaths = state.attachedFiles.map((f) => f.localPath).filter(Boolean);
  const fileNames = state.attachedFiles.map((f) => f.name).join(' + ');

  if (!useExistingTranscript && filePaths.length === 0) {
    showToast('Selecione primeiro uma reunião na Coluna 1 (Google Drive) ou envie um arquivo do PC!', 'error');
    return;
  }

  // Fecha o modal imediatamente ao clicar em "Refazer Ata com o Agente 2" para exibir a tela de carregamento central com cronômetro e barra de progresso!
  if (useExistingTranscript) {
    document.getElementById('transcriptModal').classList.add('hidden');
  }

  const regenBtn = document.getElementById('regenerateFromTranscriptBtn');
  if (regenBtn) regenBtn.disabled = true;
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = '⏳ IA Trabalhando...';

  const stopOverlay = showAiLoadingOverlay(
    useExistingTranscript
      ? '✍️ O Agente 2 está gerando a Ata Oficial a partir da sua Transcrição...'
      : `🧠 Transcrevendo e Redigindo Ata: ${fileNames}`,
    useExistingTranscript
      ? 'Etapa 1/2: Lendo a transcrição revisada e filtrando conversas paralelas...'
      : 'Agente 1/2 (Transcritor): Ouvindo o áudio e escrevendo a transcrição fiel completa...'
  );

  try {
    const payload = useExistingTranscript
      ? { existingTranscription: document.getElementById('transcriptModalTextarea').value, meetingDate }
      : { filePaths, meetingDate };

    const res = await fetch('/api/ai/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Erro ao gerar rascunho');

    if (data.transcription) {
      state.lastTranscription = data.transcription;
      document.getElementById('transcriptModalTextarea').value = data.transcription;
    }

    if (data.htmlBody) {
      document.getElementById('a4RichEditor').innerHTML = data.htmlBody;
    }
    sortDeliverablesInRichEditor(false);
    refreshMemberChipsStatus();

    const sheet = document.getElementById('a4SheetCard');
    if (sheet) {
      sheet.classList.add('flash-done');
      setTimeout(() => sheet.classList.remove('flash-done'), 2200);
    }

    document.getElementById('transcriptModal').classList.add('hidden');

    showAiStatusBanner({
      icon: '✅',
      message: `Ata concluída pelos 2 Agentes (${fileNames || meetingDate})! Você pode ver a transcrição bruta do áudio clicando ao lado.`,
      isInfo: false,
      showTranscribeBtn: false,
      showTranscriptViewBtn: Boolean(state.lastTranscription)
    });
    showToast('✅ Ata gerada com sucesso pelos 2 Agentes!', 'success');
  } catch (err) {
    showAiStatusBanner({
      icon: '❌',
      message: `Falha na transcrição: ${err.message}`,
      isInfo: true,
      showTranscribeBtn: true,
      showTranscriptViewBtn: Boolean(state.lastTranscription)
    });
    showToast(err.message, 'error');
  } finally {
    stopOverlay();
    btn.disabled = false;
    btn.textContent = orig;
    if (regenBtn) regenBtn.disabled = false;
  }
}

// =========================================================================
// SAÍDA DUPLA: BOTÃO 1 (EXPORTAR PDF LOCAL/AVULSA) & BOTÃO 2 (PUBLICAR NO DRIVE)
// =========================================================================
function triggerPdfDownloadFromBase64(pdfBase64, fileName) {
  const link = document.createElement('a');
  link.href = `data:application/pdf;base64,${pdfBase64}`;
  link.download = fileName;
  link.click();
}

async function handleExportLocalPdf() {
  const btn = document.getElementById('exportLocalPdfBtn');
  sortDeliverablesInRichEditor(false);

  const sequenceNumber = Number(document.getElementById('studioSeqInput').value) || 1;
  const meetingDate = document.getElementById('studioDateInput').value.trim() || '27/07/2026';
  const htmlBody = document.getElementById('a4RichEditor').innerHTML;

  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = '⏳ Gerando PDF Oficial...';

  try {
    const res = await fetch('/api/pdf/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sequenceNumber, meetingDate, htmlBody })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Falha ao gerar PDF');

    triggerPdfDownloadFromBase64(data.pdfBase64, data.fileName);
    showToast(`PDF Oficial exportado com sucesso: ${data.fileName}`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

async function handlePublishDrivePdf() {
  const btn = document.getElementById('publishDrivePdfBtn');
  sortDeliverablesInRichEditor(false);

  const sequenceNumber = Number(document.getElementById('studioSeqInput').value) || 1;
  const meetingDate = document.getElementById('studioDateInput').value.trim() || '27/07/2026';
  const htmlBody = document.getElementById('a4RichEditor').innerHTML;
  const sourceDriveFiles = state.attachedFiles.filter((f) => f.fromDrive && f.id);

  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = '☁ Publicando no Google Drive...';

  try {
    const res = await fetch('/api/drive/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sequenceNumber,
        meetingDate,
        htmlBody,
        sourceDriveFiles
      })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Erro ao publicar ata');

    if (data.fallbackLocal) {
      triggerPdfDownloadFromBase64(data.pdfBase64, data.fileName);
      showToast(
        `O Google Drive estava indisponível (${data.driveError}). Por segurança, o PDF "${data.fileName}" foi baixado automaticamente no seu computador!`,
        'info'
      );
    } else {
      showToast(`Ata publicada em "Atas Prontas" (${data.fileName}) e áudio original padronizado!`, 'success');
      await scanGoogleDrive(false);
    }
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

// =========================================================================
// SINCRONIZAÇÃO GOOGLE DRIVE (COLUNA 1 & TELA 3 DE CONFIGURAÇÕES)
// =========================================================================
async function scanGoogleDrive(showMsg = false) {
  try {
    const res = await fetch('/api/drive/scan');
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Falha ao escanear Drive');

    state.driveQueue = data.queue || [];
    state.driveSubfolders = data.subfolders || [];

    // Atualiza nomes e contadores na Coluna 1
    document.getElementById('lblInputFolder').textContent = data.driveConfig?.inputFolderName || 'Áudios';
    document.getElementById('lblOutputFolder').textContent = data.driveConfig?.outputFolderName || 'Atas Prontas';
    document.getElementById('lblInputCount').textContent = `${data.rawFilesCount || 0} itens`;
    document.getElementById('lblOutputCount').textContent = `${data.finishedFilesCount || 0} PDFs`;

    // Atualiza badge da Capa
    document.getElementById('coverDriveBadge').innerHTML = `
      <span class="dot-status dot-green"></span>
      <span>Google Drive: Conectado (${data.driveConfig?.inputFolderName || 'Áudios'})</span>
    `;

    renderDriveQueueColumn();
    renderVisualFolderPicker(data.driveConfig);

    if (showMsg) {
      showToast('Fila do Google Drive atualizada!', 'success');
    }
  } catch (err) {
    document.getElementById('studioDriveStatusTag').textContent = '●Modo Local';
    document.getElementById('studioDriveStatusTag').className = 'status-tag tag-amber';
    if (showMsg) showToast(err.message, 'error');
  }
}

function renderDriveQueueColumn() {
  const container = document.getElementById('driveQueueList');
  if (state.driveQueue.length === 0) {
    container.innerHTML = '<div class="empty-queue">Nenhum arquivo encontrado na pasta de entrada do Drive.</div>';
    return;
  }

  container.innerHTML = state.driveQueue
    .map((item, idx) => {
      const isSelected = state.selectedQueueIndex === idx;
      const isNew = item.status === 'new';
      const rawLabel = item.files.map((f) => f.name).join(' + ');

      let tagHtml = '<span class="status-tag tag-green">Concluída</span>';
      if (isSelected) {
        tagHtml = '<span class="status-tag tag-lilac">Em Revisão</span>';
      } else if (isNew) {
        tagHtml = '<span class="status-tag tag-amber">Novo</span>';
      }

      return `
      <div class="queue-item ${isSelected ? 'selected' : ''}" data-idx="${idx}">
        <div class="queue-left">
          <span class="seq-num">${item.sequenceFormatted}</span>
          <div>
            <div class="queue-name">${rawLabel}</div>
          </div>
        </div>
        ${tagHtml}
      </div>`;
    })
    .join('');

  container.querySelectorAll('.queue-item').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.dataset.idx);
      selectDriveQueueItem(idx);
    });
  });
}

async function selectDriveQueueItem(idx) {
  const item = state.driveQueue[idx];
  if (!item) return;

  // TRAVA ANTI-MISTURA #1: Zera imediatamente qualquer áudio ou transcrição da reunião anterior!
  state.selectedQueueIndex = idx;
  state.attachedFiles = [];
  state.lastTranscription = '';
  renderDriveQueueColumn();
  renderAttachedBanner();

  const targetDate = item.dateInfo?.displayDate || 'DD/MM/AAAA';
  document.getElementById('studioSeqInput').value = item.sequenceNumber || 1;
  if (item.dateInfo?.displayDate) {
    document.getElementById('studioDateInput').value = item.dateInfo.displayDate;
  }
  updateNomenclaturePreviews();

  const rawNames = item.files.map((f) => f.name).join(' + ');
  const aiBtn = document.getElementById('runAiDraftBtn');
  aiBtn.disabled = true;

  // Limpa a folha A4 para nunca deixar o texto de outra reunião visível enquanto troca de arquivo
  document.getElementById('a4RichEditor').innerHTML = `<h1 class="ata-doc-title">ATA DE REUNIÃO – ${targetDate}</h1><p><em>Baixando o arquivo oficial <strong>"${rawNames}"</strong> do Google Drive... Aguarde a conclusão do download.</em></p>`;

  const stopOverlay = showAiLoadingOverlay(
    `☁️ Baixando Reunião #${item.sequenceFormatted} do Google Drive...`,
    `Transferindo arquivo original: ${rawNames}`
  );

  try {
    const res = await fetch('/api/drive/import-raw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: item.files })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Erro ao baixar arquivo do Drive');

    state.attachedFiles = data.downloaded.map((d) => ({
      id: d.id,
      name: d.name,
      localPath: d.localPath,
      partNumber: d.partNumber,
      fromDrive: true
    }));

    document.getElementById('a4RichEditor').innerHTML = `<h1 class="ata-doc-title">ATA DE REUNIÃO – ${targetDate}</h1><p><em>✅ Arquivo <strong>"${rawNames}"</strong> verificado e pronto! Clique em <strong>"✨ Transcrever Agora com IA"</strong> na faixa acima (ou no topo) para que o <strong>Agente 1</strong> transcreva o áudio e o <strong>Agente 2</strong> monte a Ata desta reunião.</em></p>`;

    renderAttachedBanner();
    updateNomenclaturePreviews();
    showAiStatusBanner({
      icon: '☁️',
      message: `Áudio "${rawNames}" baixado e isolado com sucesso! Clique no botão ao lado para a IA transcrever.`,
      isInfo: true,
      showTranscribeBtn: true,
      showTranscriptViewBtn: false
    });
    showToast(`Reunião #${item.sequenceFormatted} pronta! Clique em "✨ Transcrever Agora com IA".`, 'success');
  } catch (err) {
    state.attachedFiles = [];
    renderAttachedBanner();
    document.getElementById('a4RichEditor').innerHTML = `<h1 class="ata-doc-title">ATA DE REUNIÃO – ${targetDate}</h1><p style="color:#DC2626;"><strong>Falha ao baixar o arquivo "${rawNames}" do Google Drive:</strong> ${err.message}</p>`;
    showAiStatusBanner({
      icon: '❌',
      message: `Não foi possível baixar "${rawNames}": ${err.message}`,
      isInfo: true,
      showTranscribeBtn: false,
      showTranscriptViewBtn: false
    });
    showToast(err.message, 'error');
  } finally {
    stopOverlay();
    aiBtn.disabled = false;
  }
}

// Renderiza o Seletor Visual de Pastas na Tela 3
function renderVisualFolderPicker(driveConfig = {}) {
  const listEl = document.getElementById('visualFoldersList');
  if (!listEl) return;

  const folders = state.driveSubfolders || [];
  const inId = driveConfig.inputFolderId || document.getElementById('cfgInputFolderInput').value.trim();
  const outId = driveConfig.outputFolderId || document.getElementById('cfgOutputFolderInput').value.trim();

  if (folders.length === 0) {
    listEl.innerHTML = '<div class="folder-row">Clique em "🔍 Auto-Detectar Pastas" acima para listar as pastas do seu Drive.</div>';
    return;
  }

  listEl.innerHTML = folders
    .map((f) => {
      const isIn = f.id === inId;
      const isOut = f.id === outId;
      const rowClass = isIn ? 'selected-in' : isOut ? 'selected-out' : '';

      return `
      <div class="folder-row ${rowClass}">
        <span>📁 ${f.name}</span>
        <div class="folder-row-actions">
          <button type="button" class="f-btn-in" data-id="${f.id}" data-name="${f.name}">
            ${isIn ? '📥 PASTA DE ENTRADA ATIVA' : 'Definir Entrada'}
          </button>
          <button type="button" class="f-btn-out" data-id="${f.id}" data-name="${f.name}">
            ${isOut ? '📤 PASTA DE DESTINO ATIVA' : 'Definir Destino'}
          </button>
        </div>
      </div>`;
    })
    .join('');

  listEl.querySelectorAll('.f-btn-in').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('cfgInputFolderInput').value = btn.dataset.id;
      renderVisualFolderPicker({
        inputFolderId: btn.dataset.id,
        outputFolderId: document.getElementById('cfgOutputFolderInput').value.trim()
      });
    });
  });

  listEl.querySelectorAll('.f-btn-out').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('cfgOutputFolderInput').value = btn.dataset.id;
      renderVisualFolderPicker({
        inputFolderId: document.getElementById('cfgInputFolderInput').value.trim(),
        outputFolderId: btn.dataset.id
      });
    });
  });
}

async function loadSystemConfig() {
  try {
    const res = await fetch('/api/config');
    const data = await res.json();
    if (!data.ok) return;

    state.config = data.config || {};
    const cfg = state.config;

    document.getElementById('cfgGeminiKeyInput').value = cfg.ai?.geminiApiKey || '';
    const savedModel = cfg.ai?.model;
    document.getElementById('cfgGeminiModelSelect').value =
      (!savedModel || savedModel === 'gemini-2.5-flash' || savedModel === 'gemini-2.0-flash')
        ? 'gemini-3.8-flash'
        : savedModel;
    document.getElementById('cfgMembersInput').value = (cfg.members || []).join(', ');
    document.getElementById('cfgInputFolderInput').value = cfg.drive?.inputFolderId || '';
    document.getElementById('cfgOutputFolderInput').value = cfg.drive?.outputFolderId || '';

    document.getElementById('a4InstTitle').textContent = cfg.institution || 'UNIVERSIDADE FEDERAL DE UBERLÂNDIA • FACOM';
    document.getElementById('a4GroupTitle').textContent = cfg.groupName || 'Programa de Educação Tutorial — Sistemas de Informação (PET-SI)';

    refreshMemberChipsStatus();
  } catch (err) {
    console.error('Erro ao carregar config:', err);
  }
}

async function handleSaveConfig() {
  const members = document
    .getElementById('cfgMembersInput')
    .value.split(/[\r\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const payload = {
    members,
    drive: {
      inputFolderId: document.getElementById('cfgInputFolderInput').value.trim(),
      outputFolderId: document.getElementById('cfgOutputFolderInput').value.trim(),
      renameInputFiles: true
    },
    ai: {
      geminiApiKey: document.getElementById('cfgGeminiKeyInput').value.trim(),
      model: document.getElementById('cfgGeminiModelSelect').value
    }
  };

  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Erro ao salvar configurações');

    state.config = data.config;
    refreshMemberChipsStatus();
    showToast('Configurações salvas com segurança!', 'success');
    showScreen('studio');
    await scanGoogleDrive(false);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// =========================================================================
// INICIALIZAÇÃO GERAL & PWA
// =========================================================================
document.addEventListener('DOMContentLoaded', async () => {
  // Registrar Service Worker para App PWA no Chrome
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.pwaDeferredPrompt = e;
    const btn = document.getElementById('installPwaBtn');
    btn.textContent = '📲 Instalar App no Chrome';
  });

  document.getElementById('installPwaBtn').addEventListener('click', async () => {
    if (state.pwaDeferredPrompt) {
      state.pwaDeferredPrompt.prompt();
      await state.pwaDeferredPrompt.userChoice;
      state.pwaDeferredPrompt = null;
    } else {
      showToast('Para instalar como App, clique no ícone de instalação na barra de endereço do Google Chrome ou Edge!', 'info');
    }
  });

  // Navegação entre as 3 Telas
  document.getElementById('goToStudioBtn').addEventListener('click', () => showScreen('studio'));
  document.getElementById('goToConfigFromCoverBtn').addEventListener('click', () => showScreen('config'));
  document.getElementById('backToCoverBtn').addEventListener('click', () => showScreen('cover'));
  document.getElementById('openConfigFromStudioBtn').addEventListener('click', () => showScreen('config'));
  document.getElementById('openConfigFolderIn').addEventListener('click', () => showScreen('config'));
  document.getElementById('openConfigFolderOut').addEventListener('click', () => showScreen('config'));
  document.getElementById('closeConfigBtn').addEventListener('click', () => showScreen('studio'));

  // Inicializar Folha A4 com conteúdo editável
  const editor = document.getElementById('a4RichEditor');
  editor.innerHTML = INITIAL_A4_HTML;
  editor.addEventListener('input', () => {
    refreshMemberChipsStatus();
  });

  // Barra de ferramentas do Mini Editor
  document.querySelectorAll('.editor-toolbar .tool-btn[data-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyRichCommand(btn.dataset.cmd, btn.dataset.val || null);
    });
  });

  document.getElementById('editorFontSelect').addEventListener('change', (e) => {
    editor.style.fontFamily = `'${e.target.value}', sans-serif`;
  });

  document.querySelectorAll('.hl-swatch').forEach((swatch) => {
    swatch.addEventListener('click', () => {
      applyHighlightColor(swatch.dataset.hl);
    });
  });

  document.getElementById('clearHighlightBtn').addEventListener('click', () => {
    applyHighlightColor('transparent');
  });

  document.getElementById('toolbarSortAzBtn').addEventListener('click', () => {
    sortDeliverablesInRichEditor(true);
  });

  document.getElementById('toolbarInsertMemberBtn').addEventListener('click', () => {
    const firstMember = (state.config.members || [])[0] || 'Petiano(a)';
    state.selectedMemberForTask = firstMember;
    document.getElementById('selectedMemberLabel').textContent = firstMember;
    const box = document.getElementById('quickMemberPrompt');
    box.classList.remove('hidden');
    document.getElementById('quickMemberTaskInput').focus();
  });

  // Inserção rápida de entrega de Petiano na Coluna 3
  document.getElementById('confirmMemberTaskBtn').addEventListener('click', () => {
    const member = state.selectedMemberForTask || 'Petiano(a)';
    const task = document.getElementById('quickMemberTaskInput').value.trim();
    if (!task) {
      showToast('Digite a entrega ou demanda cobrada.', 'error');
      return;
    }
    insertDeliverableForMember(member, task);
    document.getElementById('quickMemberPrompt').classList.add('hidden');
  });

  document.getElementById('cancelMemberTaskBtn').addEventListener('click', () => {
    document.getElementById('quickMemberPrompt').classList.add('hidden');
  });

  // Inputs de Nº da Ata e Data
  document.getElementById('studioSeqInput').addEventListener('input', updateNomenclaturePreviews);
  document.getElementById('studioDateInput').addEventListener('input', updateNomenclaturePreviews);

  // Gravador de Reunião no Topo
  document.getElementById('recToggleBtn').addEventListener('click', handleToggleRecording);
  document.getElementById('recPauseBtn').addEventListener('click', handlePauseResumeRecording);
  document.getElementById('recSaveOriginalBtn').addEventListener('click', handleSaveRecordedAudio);

  // IA & Upload Local & Modal de Transcrição do Agente 1
  document.getElementById('runAiDraftBtn').addEventListener('click', () => handleGenerateAiDraft(false));
  document.getElementById('aiBannerActionBtn').addEventListener('click', () => handleGenerateAiDraft(false));
  document.getElementById('aiBannerViewTranscriptBtn').addEventListener('click', openTranscriptModal);
  document.getElementById('toolbarViewTranscriptBtn').addEventListener('click', openTranscriptModal);
  document.getElementById('closeTranscriptModalBtn').addEventListener('click', () => {
    document.getElementById('transcriptModal').classList.add('hidden');
  });
  document.getElementById('regenerateFromTranscriptBtn').addEventListener('click', () => {
    handleGenerateAiDraft(true);
  });
  document.getElementById('aiBannerCloseBtn').addEventListener('click', () => {
    document.getElementById('aiStatusBanner').classList.add('hidden');
  });
  const localFileInput = document.getElementById('localFileInput');
  document.getElementById('uploadLocalFileBtn').addEventListener('click', () => localFileInput.click());
  localFileInput.addEventListener('change', (e) => handleLocalFilesUpload(e.target.files));

  // Botões Finais de Saída (Local/Avulsa vs. Google Drive)
  document.getElementById('exportLocalPdfBtn').addEventListener('click', handleExportLocalPdf);
  document.getElementById('publishDrivePdfBtn').addEventListener('click', handlePublishDrivePdf);

  // Drive Sync & Configurações
  document.getElementById('refreshDriveQueueBtn').addEventListener('click', () => scanGoogleDrive(true));
  document.getElementById('saveConfigBtn').addEventListener('click', handleSaveConfig);
  document.getElementById('autoDetectFoldersBtn').addEventListener('click', async () => {
    showToast('Detectando pastas "Atas de Reuniões", "Áudios" e "Atas Prontas" no seu Drive...', 'info');
    const res = await fetch('/api/drive/discover', { method: 'POST' });
    const data = await res.json();
    if (data.ok) {
      await loadSystemConfig();
      await scanGoogleDrive(true);
    } else {
      showToast(data.error || 'Erro ao detectar pastas.', 'error');
    }
  });

  // Boot inicial
  await loadSystemConfig();
  updateNomenclaturePreviews();
  await scanGoogleDrive(false);
});
