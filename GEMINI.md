# Projeto PET-SI UFU (Sistemas de Informação - Universidade Federal de Uberlândia)

## Contexto do Grupo (Personalizar antes de usar)
- **Responsável pelas Atas:** [Seu Nome], estudante de Sistemas de Informação (SI) na UFU e integrante do **PET-SI**.
- **Tutor(a) do PET-SI:** [Nome do(a) Tutor(a)].
- **Integrantes do PET-SI:** [Liste aqui os nomes dos integrantes atuais para ajudar o modelo a grafar corretamente os nomes durante a transcrição de áudios].
- **Siglas e Termos Recorrentes da UFU / PET-SI:**
  - **PPPs:** Plantões Pedagógicos / Avaliações do PET.
  - **WTDCC / TechWeek:** Eventos acadêmicos da FACOM/UFU.
  - **SIEX / Certifica UFU / PROEXC:** Sistemas e pró-reitoria de extensão e emissão de certificados da UFU.
  - **DACOMP:** Diretório Acadêmico da Computação.
  - **FAU:** Fundação de Apoio Universitário.
  - **CLAA:** Comitê Local de Acompanhamento e Avaliação.
  - **Wolf Wallet:** Carteira virtual web do caixinha do PET-SI.
  - **UberHub / TechKids / CinePET / Multicom / PETCast / Red Hat Academy / Congado:** Projetos e ações em que o PET-SI atua.

---

## Regra Obrigatória para Elaboração de Atas de Reunião via Google Drive

As atas não devem ser salvas na pasta local da Área de Trabalho. Todo o fluxo ocorre integrado ao **Google Drive** (plugin `gdrive`), dentro da pasta **`PET` > `Atas de Reuniões`**, utilizando diretório local temporário (`scratch`) apenas para leitura e conversão de arquivos.

### Organização das Pastas no Google Drive (`PET` > `Atas de Reuniões`)
- **Pasta de Origem (`Áudios e Arquivos Brutos` / `Áudios`):** Contém os arquivos originais das reuniões (áudios `.m4a`/`.mp3`/`.wav`, PDFs com formatação antiga e Google Docs com transcrições/resumos), organizados e renomeados de forma padronizada.
- **Pasta de Destino (`Atas Prontas`):** Contém exclusivamente os PDFs finais padronizados das atas, nomeados no formato **`NN - Ata de Reunião (DD-MM-AAAA).pdf`** (ex.: `01 - Ata de Reunião (DD-MM-AAAA).pdf`), mantendo a ordem cronológica automática.

### Regras Especiais de Entrada
1. **Múltiplos Formatos Suportados:**
   - **Áudios (`.m4a`, `.mp3`, `.wav`):** Ouvir na íntegra via `read_file`, filtrando conversas paralelas e brincadeiras.
   - **PDFs (texto em outra formatação):** Ler o conteúdo integral e reformatar para o padrão oficial do PET-SI.
   - **Google Docs / Word (transcritos ou resumidos):** Exportar/ler o texto e estruturar no formato oficial de ata do PET-SI.
2. **Áudios Divididos (1ª e 2ª Parte da mesma data):**
   - Quando houver dois ou mais arquivos de áudio referentes à mesma data de reunião (ex.: "primeira parte" e "segunda parte"), ouvir ambos sequencialmente e consolidar todo o conteúdo em **uma única ata** para aquela data.

---

### Fluxo em 2 Etapas (Revisão Prévia + Upload do PDF no Drive)

#### Etapa 1: Rascunho em Texto para Revisão (Antes de gerar/subir o PDF)
1. Baixe/exporte os arquivos de origem do Google Drive para a pasta temporária (`scratch`).
2. Analise o conteúdo (ouvindo o(s) áudio(s) ou lendo o PDF/Doc) e filtre rigorosamente conversas paralelas, piadas e assuntos fora de pauta.
3. Crie **primeiro APENAS o rascunho em Markdown** (Artefato com `RequestFeedback: true`) seguindo exatamente a estrutura:
   - `# ATA DE REUNIÃO – DD/MM/AAAA`
   - `## 1. Pautas e Discussões`
     - Subtópicos numerados (`### 1.1. ...`, `### 1.2. ...`, etc.) em tom formal, objetivo e impessoal, com bullet points (`* **Tópico:** Descrição...`) e sub-bullets quando aplicável.
   - Linha divisória (`---`) antes da seção 2.
   - `## 2. Anexos e Entregas Individuais Cobradas`
     - Texto introdutório: `Abaixo constam os status das entregas e demandas individuais atribuídas aos petianos (em ordem alfabética):`
     - Lista em **ordem alfabética** pelo nome do(a) petiano(a) em negrito (`* **Nome:** Descrição da demanda...`).
4. **Aguarde o aceite do usuário:** Mostre o texto para o usuário revisar e aguarde o aceite explícito antes de gerar e subir o PDF.

#### Etapa 2: Geração do PDF Oficial e Upload no Google Drive (Após o Aceite)
1. Após o aceite do usuário (aplicando eventuais ajustes solicitados), gere o arquivo HTML temporário em `scratch` usando o template `.agents/skills/ata-pet-si/resources/template_ata.html` (fonte `Nunito Sans`, tamanho A4, margens de 25mm, `<hr>` separando a seção 1 da seção 2).
2. Converta o HTML para PDF na pasta temporária `scratch` usando o script `.agents/skills/ata-pet-si/scripts/convert_to_pdf.ps1` (Microsoft Edge em modo headless):
   ```powershell
   .\.agents\skills\ata-pet-si\scripts\convert_to_pdf.ps1 -HtmlPath "<scratch>\ata_temp.html" -PdfPath "<scratch>\NN - Ata de Reunião (DD-MM-AAAA).pdf"
   ```
3. Faça o upload do PDF final diretamente para a pasta **`Atas Prontas`** dentro de **`PET` > `Atas de Reuniões`** no Google Drive usando `gdrive mutate upload`, com o nome padronizado **`NN - Ata de Reunião (DD-MM-AAAA).pdf`**.
