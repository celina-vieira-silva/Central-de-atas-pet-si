# Central de Atas — PET-SI UFU

[![Status](https://img.shields.io/badge/status-em%20constru%C3%A7%C3%A3o-amber?style=flat-square)](#roadmap-em-construção)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-blue?style=flat-square)](#decisões-de-arquitetura)
[![Tests](https://img.shields.io/badge/tests-node%3Atest-brightgreen?style=flat-square)](#validação-e-testes-automatizados)
[![License: MIT](https://img.shields.io/badge/license-MIT-informational?style=flat-square)](./LICENSE)

> **Projeto em construção (v0.9-wip):** O núcleo da aplicação — gravação ao vivo, sincronização com Google Drive, pipeline de IA em 2 agentes, editor A4 e exportação em PDF — está funcional e em refinamento contínuo antes da versão `1.0.0`.

Aplicação full-stack e **Progressive Web App (PWA)** construída em **Node.js puro (zero dependências de runtime)** para automatizar o ciclo completo de registro de reuniões do **PET Sistemas de Informação (UFU)**: captura de áudio no navegador, fila cronológica sincronizada com Google Drive, transcrição e redação estruturada via **pipeline multiagente (Google Gemini API)**, revisão em editor A4 institucional e publicação padronizada em PDF.

---

## Visão Geral da Arquitetura

O sistema separa responsabilidades em camadas independentes (API HTTP nativa, serviços de domínio, utilitários determinísticos e interface SPA/PWA) e utiliza um **pipeline de IA em 2 etapas** para aumentar a fidelidade em reuniões longas e permitir regeneração da ata sem reenvio de áudio.

```mermaid
flowchart LR
    subgraph Client["Front-end SPA / PWA (A2-1 Midnight Clean)"]
        Rec["Web Audio + MediaRecorder"]
        Queue["Fila Cronológica & Upload"]
        Editor["Editor A4 Rich-Text + Modal de Transcrição"]
    end

    subgraph Server["Back-end Node.js (HTTP Nativo • Zero Deps)"]
        API["REST API (src/server.js)"]
        Naming["Naming & Sorting Engine"]
        DriveSvc["Drive Connector"]
        AISvc["2-Agent Gemini Pipeline"]
        PDFSvc["A4 HTML → Edge Headless PDF"]
    end

    subgraph External["Integrações Externas"]
        GDrive[("Google Drive\n(Áudios / Atas Prontas)")]
        Gemini["Google Gemini API\n(File API + Multimodal)"]
    end

    Rec --> API
    Queue --> API
    Editor --> API
    API --> Naming
    API --> DriveSvc <--> GDrive
    API --> AISvc <--> Gemini
    API --> PDFSvc
```

---

## Principais Funcionalidades

- **Gravação de Reuniões no Navegador:** Captura ao vivo via `MediaRecorder` + visualizador de espectro em tempo real (`Web Audio API`), com pausa/retomada e salvamento direto em formato padronizado.
- **Pipeline de IA em 2 Agentes (Gemini API):**
  - **Agente 1 (Transcritor Fiel):** Recebe o áudio (ou múltiplos trechos de reuniões divididas em Parte 1 / Parte 2), aplica mapeamento cronológico exaustivo em blocos `[PAUTA XX]` e mantém cache da mídia em nuvem para reutilização.
  - **Agente 2 (Redator Oficial):** Converte a transcrição revisável pelo usuário na ata formal (`1. Pautas e Discussões` e `2. Anexos, Tarefas e Entregas Cobradas` ordenadas alfabeticamente em `pt-BR`), permitindo refazer a ata em segundos após ajustes manuais no texto transcrito.
- **Sincronização Inteligente com Google Drive:** Detecta automaticamente reuniões pendentes (`Novo`), agrupa arquivos divididos da mesma data, calcula a numeração sequencial `NN` (`NN - Ata de Reunião (DD-MM-AAAA).pdf`) e padroniza os arquivos originais após publicação.
- **Editor A4 Livre com Cabeçalho Institucional:** Folha A4 editável com barra de formatação, realce colorido, inserção rápida de integrantes, ordenação automática A-Z e modal dedicado para inspeção/edição da transcrição do Agente 1.
- **Exportação PDF Resiliente:** Geração de PDF A4 (25mm de margem, tipografia `Nunito Sans`, cabeçalho vetorial UFU/FACOM/PET-SI) via Microsoft Edge Headless, com modo local/offline e fallback automático em caso de indisponibilidade de rede.

---

## Decisões de Arquitetura

| Aspecto | Decisão Adotada | Motivação |
| :--- | :--- | :--- |
| **Runtime & Dependências** | Node.js nativo (`http`, `fs`, `path`, `os`, `crypto`, `child_process`) sem `node_modules` | Elimina superfície de vulnerabilidades de terceiros, acelera inicialização e reduz atrito de manutenção. |
| **Pipeline Multiagente** | Separação entre extração factual (Agente 1) e síntese editorial (Agente 2) com `temperature: 0.0` | Mitiga alucinações e omissões em áudios longos (>30 min) e permite edição humana intermediária antes da redação final. |
| **Resiliência de I/O no Windows** | Downloads e renderizações temporárias isolados em `os.tmpdir()` | Evita bloqueios de sincronização (`EBUSY`) em pastas monitoradas pelo OneDrive e problemas de encoding com caminhos acentuados. |
| **Nomenclatura Determinística** | Parser próprio de datas (`ISO`, `DD/MM/AAAA`, `DD.MM`), partes e ordenação `pt-BR` | Garante integridade cronológica independente do formato em que os áudios brutos chegam ao Drive. |
| **Privacidade por Design** | Configurações sensíveis restritas a `config.local.json` (ignorado pelo Git) | Nenhum token, chave de API, ID de pasta do Drive ou nome pessoal é versionado no repositório. |

---

## Endpoints da API REST

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/api/config` | Retorna status das integrações, pastas configuradas e lista local de integrantes (mascarando credenciais). |
| `POST` | `/api/config` | Persiste configurações locais em `config.local.json`. |
| `GET` | `/api/drive/status` | Verifica conectividade com Google Drive e pastas configuradas. |
| `GET` | `/api/drive/folders` | Lista diretórios disponíveis no Drive para seleção visual. |
| `GET` | `/api/drive/queue` | Consolida a fila cronológica comparando arquivos brutos e atas já publicadas. |
| `POST` | `/api/upload` | Recebe arquivos locais (áudio, PDF, texto) para geração avulsa. |
| `POST` | `/api/recorder/save` | Salva gravação `.webm` do navegador com opção de envio imediato ao Drive. |
| `POST` | `/api/ai/generate` | Executa o pipeline completo (Agente 1 + Agente 2) ou apenas a reescrita (Agente 2) a partir da transcrição editada. |
| `POST` | `/api/pdf/generate` | Renderiza a ata em PDF A4 e, opcionalmente, publica no Google Drive e padroniza o arquivo de origem. |

---

## Estrutura do Projeto

```text
Central-de-atas-pet-si/
├── public/                           # Front-end Web & PWA (A2-1 Midnight Clean)
│   ├── assets/                       # Identidade visual vetorial e ícones PWA
│   ├── css/styles.css                # Design system e layout de 3 colunas
│   ├── js/app.js                     # Controlador SPA, MediaRecorder, Editor A4 e API client
│   ├── index.html                    # Estrutura semântica das 3 telas (Capa, Estúdio, Config)
│   ├── manifest.webmanifest          # Manifesto PWA instalável
│   └── sw.js                         # Service Worker
├── src/                              # Back-end Node.js (zero dependências de runtime)
│   ├── server.js                     # Servidor HTTP, roteamento REST e entrega estática
│   ├── services/
│   │   ├── aiService.js              # Orquestração dos 2 agentes + fallback de modelos Gemini
│   │   ├── driveService.js           # Integração Google Drive e isolamento em os.tmpdir()
│   │   └── pdfService.js             # Template A4 institucional + renderização Edge Headless
│   └── utils/
│       └── namingUtils.js            # Extração de datas, agrupamento de partes e ordenação A-Z
├── tests/
│   └── core.test.js                  # Suíte de testes unitários com node:test
├── .agents/skills/ata-pet-si/        # Skill de automação e template base
├── config.example.json               # Modelo sanitizado de configuração local
├── .editorconfig                     # Padronização de indentação e quebras de linha
├── .gitignore                        # Bloqueio de segredos, áudios, PDFs e diretórios temporários
├── LICENSE                           # Licença MIT
└── package.json                      # Scripts de execução, validação e testes
```

---

## Como Executar e Testar

### Pré-requisitos
- **Node.js 18+** (recomendado 20+)
- **Microsoft Edge** (utilizado em modo headless para geração de PDF A4)
- Chave da **Google Gemini API** (configurável pela interface) e CLI `gdrive` autenticada (opcional para modo sincronizado com Google Drive)

### Execução Local
```bash
# 1. Clone o repositório
git clone https://github.com/celina-vieira-silva/Central-de-atas-pet-si.git
cd Central-de-atas-pet-si

# 2. (Opcional) Crie sua configuração local a partir do modelo
cp config.example.json config.local.json

# 3. Inicie o servidor
npm start
```

A aplicação estará disponível em `http://localhost:3000`. Na primeira abertura, acesse **Configurações** para informar sua chave do Google AI Studio, selecionar as pastas do Drive e cadastrar os integrantes do grupo (tudo salvo apenas localmente em `config.local.json`).

### Validação e Testes Automatizados
```bash
# Verificação de sintaxe em todo o back-end e front-end
npm run check

# Execução da suíte de testes unitários (node:test)
npm test
```

---

## Roadmap (Em Construção)

- [x] Arquitetura full-stack zero-dependency com interface SPA/PWA (`A2-1 Midnight Clean`)
- [x] Gravador de áudio integrado com visualização de ondas em tempo real
- [x] Pipeline de IA em 2 agentes com fallback de modelos e modal de revisão da transcrição
- [x] Sincronização com Google Drive, agrupamento de áudios divididos e padronização cronológica
- [x] Exportação PDF A4 com cabeçalho institucional e suíte inicial de testes unitários (`node:test`)
- [ ] Pipeline de CI/CD via GitHub Actions e testes de integração para endpoints HTTP e mocks da Gemini/Drive API
- [ ] Suporte multiplataforma para renderização PDF (Chromium/Chrome além do Microsoft Edge)
- [ ] Exportação adicional em Markdown/DOCX e histórico local de versões da ata
- [ ] Suporte a perfis/templates customizáveis para uso por outros grupos e organizações

---

## Licença

Distribuído sob a licença **MIT**. Consulte [LICENSE](./LICENSE) para mais informações.
