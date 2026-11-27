const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { sortMarkdownDeliverables } = require('../utils/namingUtils');

const MIME_BY_EXT = {
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mp3',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
  '.webm': 'audio/webm',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv'
};

// Cache em memória do arquivo ativo enviado à Gemini File API para evitar re-upload de 35MB-45MB da mesma reunião
let activeCloudMediaCache = {
  cacheKey: null,
  cloudFileName: null,
  fileData: null,
  uploadedAt: 0
};

function getMimeType(filePath) {
  const ext = path.extname(filePath || '').toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

/**
 * Remove arquivos de outras reuniões na Gemini File API, preservando apenas o arquivo em cache caso seja da mesma reunião.
 */
async function cleanupOtherGeminiCloudFiles(apiKey, keepCloudFileName = null) {
  try {
    const listRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/files?key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(15000) }
    );
    if (!listRes.ok) return;
    const data = await listRes.json();
    const files = Array.isArray(data.files) ? data.files : [];
    for (const f of files) {
      if (f.name && f.name !== keepCloudFileName) {
        await fetch(`https://generativelanguage.googleapis.com/v1beta/${f.name}?key=${encodeURIComponent(apiKey)}`, {
          method: 'DELETE'
        }).catch(() => {});
      }
    }
  } catch (_) {}
}

/**
 * Faz upload de um arquivo local para a Gemini File API (com cache inteligente para não re-enviar 35MB repetidamente).
 */
async function uploadFileToGemini(filePath, apiKey) {
  const stat = await fsp.stat(filePath);
  const mimeType = getMimeType(filePath);
  const displayName = path.basename(filePath);

  if (mimeType === 'text/plain' || mimeType === 'text/markdown' || mimeType === 'text/csv') {
    const textContent = await fsp.readFile(filePath, 'utf8');
    return {
      isText: true,
      text: textContent
    };
  }

  const fileSignature = `${path.resolve(filePath)}:${stat.size}:${stat.mtimeMs}`;

  // Verifica se este exato arquivo já está ativo no cache da sessão (menos de 40 minutos)
  if (
    activeCloudMediaCache.cacheKey === fileSignature &&
    activeCloudMediaCache.cloudFileName &&
    activeCloudMediaCache.fileData &&
    Date.now() - activeCloudMediaCache.uploadedAt < 40 * 60 * 1000
  ) {
    try {
      const checkRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/${activeCloudMediaCache.cloudFileName}?key=${encodeURIComponent(apiKey)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      if (checkRes.ok) {
        const checkData = await checkRes.json();
        if (checkData.state === 'ACTIVE') {
          return {
            isFileUri: true,
            cloudFileName: activeCloudMediaCache.cloudFileName,
            fileData: activeCloudMediaCache.fileData
          };
        }
      }
    } catch (_) {}
  }

  // Se trocou de reunião, limpa arquivos antigos da nuvem primeiro
  await cleanupOtherGeminiCloudFiles(apiKey, null);

  const startUrl = `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`;
  const startRes = await fetch(startUrl, {
    method: 'POST',
    headers: {
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(stat.size),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ file: { display_name: displayName } }),
    signal: AbortSignal.timeout(30000)
  });

  if (!startRes.ok) {
    const errText = await startRes.text();
    throw new Error(`Falha ao iniciar upload na Gemini API: ${errText}`);
  }

  const uploadUrl = startRes.headers.get('x-goog-upload-url');
  const fileBuffer = await fsp.readFile(filePath);

  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(stat.size),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize'
    },
    body: fileBuffer,
    signal: AbortSignal.timeout(120000)
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Falha no upload do arquivo para Gemini API: ${errText}`);
  }

  const uploadData = await uploadRes.json();
  const fileUri = uploadData.file?.uri;
  const cloudFileName = uploadData.file?.name;

  let state = uploadData.file?.state;
  let attempts = 0;
  while (state === 'PROCESSING' && attempts < 40) {
    await new Promise((r) => setTimeout(r, 1500));
    const checkRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${cloudFileName}?key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(10000) }
    );
    if (checkRes.ok) {
      const checkData = await checkRes.json();
      state = checkData.state;
    }
    attempts++;
  }

  if (state === 'FAILED') {
    throw new Error(`O processamento do arquivo de áudio (${displayName}) falhou na Gemini API.`);
  }

  // Aguarda 2.5s após upload de arquivo grande para o cluster do Gemini finalizar a indexação de áudio
  await new Promise((r) => setTimeout(r, 2500));

  const fileData = { mimeType, fileUri };

  // Salva no cache para reutilização imediata se necessário
  activeCloudMediaCache = {
    cacheKey: fileSignature,
    cloudFileName,
    fileData,
    uploadedAt: Date.now()
  };

  return {
    isFileUri: true,
    cloudFileName,
    fileData
  };
}

/**
 * Chama a Gemini API usando EXCLUSIVAMENTE os modelos rápidos e estáveis 200 OK da chave (`gemini-3.5-flash-lite` e `gemini-flash-lite-latest`),
 * com auto-retry inteligente (pausa de 4s em caso de limite de taxa) e timeout amplo de 180s (3 minutos) para áudios longos.
 */
async function callGeminiWithFallback({ apiKey, promptText, mediaParts = [] }) {
  // Coloca o modelo COMPLETO (gemini-3-flash-preview) em 1º lugar para ouvir os 40+ minutos inteiros do áudio sem truncar após 10 minutos!
  const fastModels = [
    'gemini-3-flash-preview',
    'gemini-3.5-flash-lite',
    'gemini-flash-lite-latest',
    'gemini-3.1-flash-lite-preview',
    'gemini-3.1-flash-lite'
  ];

  let lastErrBody = '';
  let lastStatus = 0;

  for (let round = 0; round < 2; round++) {
    for (const candidate of fastModels) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidate)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const bodyPayload = {
          contents: [
            {
              role: 'user',
              parts: [...mediaParts, { text: promptText }]
            }
          ],
          generationConfig: {
            temperature: 0.0
          }
        };

        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyPayload),
          signal: AbortSignal.timeout(90000)
        });

        if (res.ok) {
          const data = await res.json();
          const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n').trim() || '';
          if (text && text.length > 15) {
            return { text, usedModel: candidate };
          }
        } else {
          lastStatus = res.status;
          lastErrBody = await res.text();
          if ([429, 503].includes(res.status)) {
            // Aguarda 3.5 segundos antes de tentar o próximo modelo rápido para respeitar o limite por segundo do plano gratuito
            await new Promise((r) => setTimeout(r, 3500));
            continue;
          }
        }
      } catch (err) {
        lastStatus = 504;
        lastErrBody = err.message;
        await new Promise((r) => setTimeout(r, 2500));
      }
    }
  }

  throw new Error(`Erro na chamada da Gemini API (${lastStatus}): ${lastErrBody}`);
}

/**
 * ============================================================================
 * AGENTE 1: TRANSCRITOR FIEL DO ÁUDIO (1 Chamada Limpa, Sem Concorrência!)
 * ============================================================================
 * Faz UMA ÚNICA chamada estruturada exigindo a transcrição dividida em 3 partes
 * (Início, Meio e Fim da reunião) para não estourar o limite de requisições simultâneas do plano gratuito.
 */
async function runAgent1SinglePassStructuredTranscriber({ apiKey, mediaParts, config = {} }) {
  const members = Array.isArray(config.members) && config.members.length > 0
    ? config.members.join(', ')
    : '';
  const glossary = Array.isArray(config.glossary) && config.glossary.length > 0
    ? config.glossary.map((g) => `- ${g}`).join('\n')
    : '';
  const tutor = config.tutorName || 'Tutor(a)';

  const prompt = `Você é o Agente 1 — Transcritor e Fichador Estruturado de Reuniões do PET Sistemas de Informação (PET-SI UFU).

DICIONÁRIO DE CONTEXTO E CORREÇÃO ORTOGRÁFICA DA UFU / PET-SI (USE PARA GRAFAR CORRETAMENTE QUANDO OUVIR NO ÁUDIO):
- Tutor do grupo: ${tutor}
- Integrantes do PET-SI (referência de grafia caso o nome seja falado): ${members}
- Curso de graduação: BSI (Bacharelado em Sistemas de Informação da FACOM/UFU) possui do 1º ao 8º período (ATENÇÃO: nunca confunda a idade de um aluno, como "19 anos", com "19º período"!).
- Siglas oficiais da UFU:
  - CLAA: Comitê Local de Acompanhamento e Avaliação (sempre com dois "A"s: CLAA)
  - SIEX / PROEXC / PROPP / Certifica UFU: Sistemas e pró-reitorias da UFU
  - FACOM / DACOMP / FAU: Faculdade de Computação, Diretório Acadêmico e Fundação de Apoio
${glossary}

REGRAS CRÍTICAS DE VARREDURA DO ÁUDIO INTEIRO (DO MINUTO 00:00 ATÉ O MINUTO FINAL ~40:00):
1. PROIBIDO PARAR NOS PRIMEIROS 10 MINUTOS!
   - Você DEVE percorrer a gravação inteira em janelas de 3 em 3 minutos até o último segundo do áudio ([00:00-05:00], [05:00-10:00], [10:00-15:00], [15:00-20:00], [20:00-25:00], [25:00-30:00], [30:00-35:00], [35:00-FIM]).
   - Muitas das pautas mais importantes da reunião acontecem a partir do minuto 15:00, 20:00, 25:00 e 30:00 (como parcerias com empresas/bancos, eventos externos, votações de advertência, vendas de materiais, solicitações de outros cursos, etc.). Você é OBRIGADO a ouvir e fichar TODAS elas!
2. FILTRO PRÉ-ATIVO DE CONVERSA INFORMAL:
   - Descarte gostos pessoais (música, lazer), piadas, risadas e comentários fora de pauta.
3. PROIBIDO USAR FRASES VAGAS:
   - Anote TODOS os fatos concretos, explicações do tutor e dos petianos, nomes de empresas/bancos/órgãos, números de vagas, quantidades, valores em reais, datas, auditórios/salas, prazos e nomes citados.
4. MOLDE FIXO OBRIGATÓRIO (Gere uma ficha [PAUTA XX] para CADA assunto discutido ao longo de todos os minutos do áudio — normalmente entre 8 e 14 pautas por reunião):

[PAUTA 01] (Minuto aproximado: MM:SS): <Título claro e específico do 1º assunto discutido>
• O que foi falado / explicado: <Detalhamento completo e concreto com todos os fatos, explicações, números, datas, locais e contexto falados no áudio>
• O que ficou decidido: <Qual foi a decisão, regra, orientação ou alinhamento final definido sobre este assunto>
• Tarefa / Pendência gerada: <Descrição clara do que precisa ser feito + Responsável(is) + Prazo (ou "Nenhuma tarefa específica")>

[PAUTA 02] (Minuto aproximado: MM:SS): <Título claro e específico do 2º assunto discutido>
• O que foi falado / explicado: <Detalhamento completo e concreto...>
• O que ficou decidido: <Decisão ou orientação definida...>
• Tarefa / Pendência gerada: <Tarefa a ser feita + Responsável + Prazo (ou "Nenhuma tarefa específica")>

(Continue criando [PAUTA 03], [PAUTA 04], [PAUTA 05], [PAUTA 06], [PAUTA 07], [PAUTA 08], [PAUTA 09], [PAUTA 10], [PAUTA 11]... cobrindo TODOS os minutos do áudio até o encerramento da reunião!)`;

  return await callGeminiWithFallback({
    apiKey,
    promptText: prompt,
    mediaParts
  });
}

/**
 * ============================================================================
 * AGENTE 2: FILTRO DE RUÍDO E REDATOR ESPECIALISTA EM ATA (Transcript-to-Ata)
 * ============================================================================
 * Recebe APENAS o texto transcrito pelo Agente 1 (sem re-enviar o arquivo de áudio de 35 MB!).
 * Filtra conversas paralelas e redige a Ata Oficial completa com Ponto 1 detalhado e Ponto 2 por Tarefa.
 */
async function runAgent2AtaWriter({ apiKey, transcriptionText, meetingDate = 'DD/MM/AAAA', config = {} }) {
  const members = Array.isArray(config.members) && config.members.length > 0
    ? config.members.join(', ')
    : '';
  const tutor = config.tutorName || 'Tutor(a)';

  const writerPrompt = `Você é o Agente 2 — Redator Oficial de Atas de Reunião do ${config.groupName || 'PET Sistemas de Informação (PET-SI UFU)'}.
Abaixo está o FICHAMENTO PADRONIZADO POR PAUTAS ([PAUTA 01], [PAUTA 02], [PAUTA 03]...) extraído da reunião realizada em ${meetingDate}.

REGRAS OBRIGATÓRIAS:
1. FIDELIDADE TOTAL AO FICHAMENTO DA TRANSCRIÇÃO:
   - Transforme CADA [PAUTA XX] da transcrição abaixo em um subtópico correspondente na Seção 1 (### 1.1., ### 1.2., ### 1.3., ### 1.4., ### 1.5., etc.).
   - Use todas as informações dos campos "• O que foi falado / explicado" e "• O que ficou decidido" para escrever parágrafos e bullet points ricos, formais, completos e bem explicados.
   - NUNCA invente assuntos fora da transcrição e mantenha as siglas oficiais da UFU (como CLAA com dois "A"s, BSI de 1º a 8º período, SIEX, PROEXC, FACOM, DACOMP).

2. SEÇÃO 2 ORGANIZADA POR TAREFA A SER FEITA ("## 2. Anexos, Tarefas e Entregas Cobradas"):
   - Reúna todos os itens marcados em "• Tarefa / Pendência gerada" (ignorando os que dizem "Nenhuma tarefa específica") e organize a Seção 2 POR TAREFA / DEMANDA A SER FEITA (e NÃO por lista de pessoas!).
   - Formato de cada item:
     * **[Nome da Tarefa ou Demanda]:** [Descrição detalhada do que precisa ser feito, incluindo prazos e responsável(is) caso mencionados na transcrição].

3. Grafia correta de nomes caso apareçam na transcrição: Tutor ${tutor}; integrantes: ${members}.
4. Responda diretamente com o Markdown da ata (sem blocos \`\`\` ao redor):

# ATA DE REUNIÃO – ${meetingDate}

## 1. Pautas e Discussões

### 1.1. [Título da 1ª Pauta]
[Parágrafo introdutório.]

* **[Tópico]:** [Explicação completa e detalhada].

(Crie ### 1.2., ### 1.3., ### 1.4., ### 1.5., etc. para cobrir todos os assuntos do início, meio e fim da reunião!)

---

## 2. Anexos, Tarefas e Entregas Cobradas

Abaixo constam as tarefas, encaminhamentos e demandas cobradas na reunião:

* **[Nome da Tarefa / Demanda]:** [Descrição detalhada do que deve ser feito].

---
TRANSCRIÇÃO DA REUNIÃO (${meetingDate}):
"""
${transcriptionText}
"""`;

  return await callGeminiWithFallback({
    apiKey,
    promptText: writerPrompt,
    mediaParts: [],
    maxOutputTokens: 8192
  });
}

async function generateAtaWithAI({ filePaths = [], rawNotes = '', existingTranscription = '', meetingDate = 'DD/MM/AAAA', config = {} }) {
  const apiKey = (config.ai?.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();

  if (!apiKey) {
    throw new Error('Chave da Gemini API não configurada. Adicione sua chave na tela de Configurações.');
  }

  if (existingTranscription && existingTranscription.trim().length > 30) {
    const step2 = await runAgent2AtaWriter({
      apiKey,
      transcriptionText: existingTranscription.trim(),
      meetingDate,
      config
    });
    let markdown = step2.text.replace(/^```(?:markdown|md)?\s*\r?\n/i, '').replace(/\r?\n```\s*$/i, '');
    markdown = sortMarkdownDeliverables(markdown);
    return {
      mode: 'agent2_from_transcript',
      usedModel: step2.usedModel,
      transcription: existingTranscription.trim(),
      markdown
    };
  }

  const validFiles = [];
  for (const fp of filePaths) {
    if (fp && fs.existsSync(fp) && fs.statSync(fp).size > 0) {
      validFiles.push(fp);
    }
  }

  if (validFiles.length === 0 && (!rawNotes || !rawNotes.trim())) {
    throw new Error('Nenhum áudio ou arquivo da reunião foi carregado. Clique primeiro na reunião desejada na Coluna 1 (Google Drive) e aguarde o download concluir.');
  }

  const mediaParts = [];
  const textTranscripts = [];

  for (const fp of validFiles) {
    const uploaded = await uploadFileToGemini(fp, apiKey);
    if (uploaded.isText) {
      textTranscripts.push(uploaded.text);
    } else if (uploaded.isFileUri) {
      mediaParts.push({ fileData: uploaded.fileData });
    }
  }

  let fullTranscription = '';

  if (mediaParts.length > 0) {
    // 1. Executa o Agente 1 (1 única chamada limpa sem concorrência!)
    const agent1Result = await runAgent1SinglePassStructuredTranscriber({
      apiKey,
      mediaParts,
      config
    });
    fullTranscription = agent1Result.text;

    // 2. Pausa de 2 segundos para respeitar o limite por segundo do plano gratuito da Gemini API antes de chamar o Agente 2
    await new Promise((r) => setTimeout(r, 2000));
  }

  if (textTranscripts.length > 0) {
    fullTranscription = `${fullTranscription}\n\n${textTranscripts.join('\n\n')}`.trim();
  }

  if (rawNotes && rawNotes.trim()) {
    fullTranscription = `${fullTranscription}\n\n[Anotações Complementares]:\n${rawNotes.trim()}`.trim();
  }

  if (!fullTranscription || fullTranscription.length < 20) {
    throw new Error('O Agente 1 não conseguiu extrair áudio audível deste arquivo.');
  }

  // 3. Executa o Agente 2 (lê apenas o texto transcrito — zero peso de áudio!)
  const agent2Result = await runAgent2AtaWriter({
    apiKey,
    transcriptionText: fullTranscription,
    meetingDate,
    config
  });

  let markdown = agent2Result.text.replace(/^```(?:markdown|md)?\s*\r?\n/i, '').replace(/\r?\n```\s*$/i, '');
  markdown = sortMarkdownDeliverables(markdown);

  return {
    mode: 'two_agents_sequential_pipeline',
    usedModel: agent2Result.usedModel,
    transcription: fullTranscription,
    verifiedFiles: validFiles.map((p) => path.basename(p)),
    markdown
  };
}

module.exports = {
  generateAtaWithAI
};
