---
name: ata-pet-si
description: >-
  Elabora e padroniza atas das reuniões semanais do PET Sistemas de Informação (PET-SI UFU) a partir de áudios (.m4a, .mp3, .wav), PDFs ou Google Docs armazenados no Google Drive (pasta PET > Atas de Reuniões). Use esta skill sempre que a usuária pedir para transcrever, formatar ou organizar atas de reunião do PET no Google Drive.
---

# Elaboração e Organização de Atas de Reunião do PET-SI UFU (Google Drive)

Siga rigorosamente o fluxo abaixo sempre que o usuário solicitar a elaboração, padronização ou organização de atas do PET-SI.

## Estrutura no Google Drive (`PET` > `Atas de Reuniões`)

1. **Não salve arquivos finais na Área de Trabalho local:** Utilize apenas o diretório temporário da sessão (`<appDataDir>\brain\<conversation-id>\scratch`) para baixar/exportar insumos e gerar os PDFs antes do upload.
2. **Organização das Pastas no Drive:**
   - **`Áudios e Arquivos Brutos` (ou `Áudios`):** Pasta onde ficam organizados e renomeados os áudios, PDFs antigos e Docs de transcrição/resumo.
   - **`Atas Prontas`:** Pasta onde são salvos todos os PDFs finais padronizados das atas.
3. **Nomenclatura Padrão das Atas Prontas:**
   - Nomeie todos os PDFs finais na pasta `Atas Prontas` seguindo o padrão: **`NN - Ata de Reunião (DD-MM-AAAA).pdf`** (ex.: `01 - Ata de Reunião (DD-MM-AAAA).pdf`), mantendo a numeração sequencial para ordem cronológica.

## Tratamento dos Insumos de Entrada

- **Áudios Únicos (`.m4a`, `.mp3`, `.wav`):** Baixe do Drive para a pasta `scratch` e ouça com `read_file`.
- **Áudios Divididos em 2 Partes (mesma data):** Quando houver dois áudios da mesma reunião (ex.: "primeira" e "segunda" parte com a mesma data), ouça ambos os arquivos e unifique todo o conteúdo em **uma única ata** referente àquela data.
- **PDFs (com outra formatação):** Baixe para a pasta `scratch`, leia via `read_file` e reestruture todo o conteúdo para o formato oficial do PET-SI.
- **Google Docs (transcritos e resumidos):** Exporte para Markdown/texto via `gdrive readonly export <FILE_ID> <scratch>/doc.md --format md`, leia o conteúdo e estruture no formato oficial do PET-SI.

---

## Etapa 1: Rascunho em Texto para Revisão (Obrigatório antes do PDF)

1. **Filtragem de Ruído:** Descarte completamente conversas paralelas, piadas, brincadeiras e comentários fora de pauta. Mantenha apenas decisões, informes oficiais, prazos e atribuições de tarefas.
2. **Criação do Rascunho (Artefato Markdown):**
   - Crie um artefato `.md` com `RequestFeedback: true`.
   - Utilize exatamente a estrutura:
     ```markdown
     # ATA DE REUNIÃO – DD/MM/AAAA

     ## 1. Pautas e Discussões

     ### 1.1. [Título da Pauta]
     [Parágrafo introdutório opcional]
     * **[Subtópico]:** [Descrição formal e impessoal].

     ---

     ## 2. Anexos e Entregas Individuais Cobradas

     Abaixo constam os status das entregas e demandas individuais atribuídas aos petianos (em ordem alfabética):

     * **[Nome do Petiano em Ordem Alfabética]:** [Descrição clara da entrega ou demanda].
     ```
3. **Parada para Aceite:** Apresente o(s) rascunho(s) em texto ao usuário e aguarde o **aceite explícito** antes de gerar e enviar o(s) PDF(s) ao Google Drive.

---

## Etapa 2: Geração do PDF Final e Upload para o Google Drive (Somente após o Aceite)

1. Aplique no texto todas as correções solicitadas pelo usuário.
2. Gere o arquivo HTML temporário na pasta `scratch` seguindo o estilo de [template_ata.html](./resources/template_ata.html) (fonte `Nunito Sans`, A4, margens de 25mm, linha `<hr>` antes da seção 2).
3. Execute o script [convert_to_pdf.ps1](./scripts/convert_to_pdf.ps1) (que utiliza o Microsoft Edge em modo headless) para gerar o PDF na pasta `scratch`:
   ```powershell
   .\.agents\skills\ata-pet-si\scripts\convert_to_pdf.ps1 -HtmlPath "<scratch>\ata_temp.html" -PdfPath "<scratch>\NN - Ata de Reunião (DD-MM-AAAA).pdf"
   ```
4. Envie o PDF gerado para a pasta **`Atas Prontas`** no Google Drive:
   ```powershell
   gdrive mutate upload "<scratch>\NN - Ata de Reunião (DD-MM-AAAA).pdf" --parent <ID_PASTA_ATAS_PRONTAS>
   ```
5. Confirme o upload e forneça o link do arquivo/pasta no Google Drive para o usuário.
