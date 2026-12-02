import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateGuardrails } from "../src/ai/guardrails.ts";
import { AiPipelineManager } from "../src/ai/pipeline.ts";
import {
  computeCompetitivePricing,
  computeRankingScore,
  parsePayToBRL,
} from "../src/ai/scoring.ts";
import { setRuntimeGeminiApiKey } from "../src/config.ts";
import { createAppDatabase } from "../src/db/index.ts";
import { createApp } from "../src/index.ts";
import {
  parseFreelancerApiResponse,
  parseFreelancerHtml,
} from "../src/scrapers/freelancer.ts";
import { parse99FreelasHtml } from "../src/scrapers/freelas99.ts";
import { parseUpworkDrop } from "../src/scrapers/upwork.ts";
import { parseWorkanaDrop } from "../src/scrapers/workana.ts";

const tempDirs: string[] = [];

function createTestContext() {
  // Keep unit/integration tests deterministic offline even when .env has GEMINI_API_KEY
  setRuntimeGeminiApiKey("");
  const dir = mkdtempSync(join(tmpdir(), "pet-scrapper-v2-"));
  tempDirs.push(dir);
  const db = createAppDatabase(join(dir, "test.sqlite"));
  const pipeline = new AiPipelineManager(db);
  const { app } = createApp({ db, pipeline });
  return { app, db, pipeline };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("99Freelas SSR parser", () => {
  test("extracts cp-datetime, exact proposal/interested counts, multiline description, exclusive flag, and bidUrl", () => {
    const html = `
      <ul>
        <li class="with-flag result-item first-with-flag" data-id="802626" data-nome="Protótipo IoT ESP32 com Case 3D">
          <div class="flags">
            <img src="exclusive.png" alt="Projeto exclusivo" title="Projeto Exclusivo." />
          </div>
          <hgroup>
            <h1 class="title">
              <a href="/project/prototipo-iot-esp32-case-3d-802626?fs=t">Protótipo IoT ESP32 com Case 3D</a>
            </h1>
            <p class="item-text information">
              Engenharia &amp; IoT | Intermediário | Publicado:
              <b class="datetime" cp-datetime="1796241397000"></b> |
              Tempo restante: <b class="datetime-restante" cp-datetime="1796846198000"></b> |
              Propostas: <b>14</b> |
              Interessados: <b>29</b>
            </p>
          </hgroup>
          <div class="item-text description formatted-text" data-content="Preciso de firmware ESP32 + LoRa.&lt;br/&gt;&lt;br/&gt;Também preciso de modelagem 3D do gabinete para impress&atilde;o 3D. Or&ccedil;amento R$ 1.800,00.">
            fallback text
          </div>
          <p class="item-text habilidades">
            <a class="habilidade">ESP32</a>
            <a class="habilidade">Modelagem 3D</a>
            <a class="habilidade">Fusion 360</a>
          </p>
          <p class="item-text client">
            <b>Cliente: </b>
            <span class="avaliacoes-star" data-score="4.8"></span>
            <span class="avaliacoes-text">(7 avaliações)</span>
          </p>
        </li>
      </ul>
    `;

    const jobs = parse99FreelasHtml(html, "engenharia-e-arquitetura");
    expect(jobs).toHaveLength(1);
    const job = jobs[0]!;
    expect(job.externalId).toBe("802626");
    expect(job.title).toBe("Protótipo IoT ESP32 com Case 3D");
    expect(job.url).toBe("https://www.99freelas.com.br/project/prototipo-iot-esp32-case-3d-802626");
    expect(job.bidUrl).toBe("https://www.99freelas.com.br/project/bid/prototipo-iot-esp32-case-3d-802626");
    expect(job.publishedAtMs).toBe(1796241397000);
    expect(job.expiresAtMs).toBe(1796846198000);
    expect(job.proposalsCount).toBe(14);
    expect(job.interestedCount).toBe(29);
    expect(job.isExclusive).toBe(true);
    expect(job.tags).toEqual(["ESP32", "Modelagem 3D", "Fusion 360"]);
    expect(job.clientRating).toBe(4.8);
    expect(job.clientReviews).toBe(7);
    expect(job.budgetText).toBe("R$ 1.800,00");
    expect(job.description).toContain("impressão 3D");
    expect(job.description).toContain("\n");
  });
});

describe("Stage 0 Anti-CREA & Compliance Guardrails", () => {
  test("hard-discards CREA/ART/laudos and academic work", () => {
    const creaJob = evaluateGuardrails({
      title: "Elaboração de PGR, PCMSO e LTCAT com emissão de ART",
      description: "Precisamos de engenheiro habilitado com CREA ativo para assinar ART e laudo.",
      category: "Engenharia",
      tags: ["CREA", "ART"],
      published_at_ms: Date.now() - 5 * 60_000,
      proposals_count: 2,
      budget_text: "R$ 2.500",
    });
    expect(creaJob.hardDiscard).toBe(true);
    expect(creaJob.discardReason).toBeTruthy();

    const predialJob = evaluateGuardrails({
      title: "Projeto elétrico predial executivo e aprovação na concessionária",
      description: "Edifício comercial de 4 andares com padrão de entrada Enel.",
      category: "Engenharia",
      tags: [],
      published_at_ms: Date.now() - 5 * 60_000,
      proposals_count: 3,
      budget_text: "Aberto",
    });
    expect(predialJob.hardDiscard).toBe(true);

    const tccJob = evaluateGuardrails({
      title: "Fazer meu TCC de Engenharia de Software",
      description: "Preciso de monografia pronta até sexta.",
      category: "Educação",
      tags: [],
      published_at_ms: Date.now() - 5 * 60_000,
      proposals_count: 1,
      budget_text: "Aberto",
    });
    expect(tccJob.hardDiscard).toBe(true);

    const peStampJob = evaluateGuardrails({
      title: "Electrical permit drawings with PE Stamp needed",
      description: "Looking for a licensed professional engineer to provide stamped drawings for commercial building.",
      category: "Engineering",
      tags: ["Electrical"],
      published_at_ms: Date.now() - 5 * 60_000,
      proposals_count: 2,
      budget_text: "$500",
    });
    expect(peStampJob.hardDiscard).toBe(true);

    const hwEnJob = evaluateGuardrails({
      title: "Write my thesis on Arduino",
      description: "Need someone to write my dissertation before Monday.",
      category: "Academic",
      tags: [],
      published_at_ms: Date.now() - 5 * 60_000,
      proposals_count: 1,
      budget_text: "$100",
    });
    expect(hwEnJob.hardDiscard).toBe(true);
  });

  test("allows multi-squad IoT + 3D + software projects and does not false-positive on 3D Art", () => {
    const valid = evaluateGuardrails({
      title: "Balança IoT com ESP32, HX711, dashboard React e case 3D para impressão STL",
      description:
        "Desenvolver firmware ESP32 lendo célula de carga HX711 via MQTT, dashboard em TypeScript e gabinete em Fusion 360 (STL).",
      category: "Engenharia & IoT",
      tags: ["ESP32", "React", "Modelagem 3D"],
      published_at_ms: Date.now() - 10 * 60_000,
      proposals_count: 3,
      budget_text: "R$ 2.200",
    });
    expect(valid.hardDiscard).toBe(false);
    expect(valid.matchedHint).toBe("multi_squad");
    expect(valid.heuristicConfidence).toBeGreaterThanOrEqual(0.6);

    const enclosure3D = evaluateGuardrails({
      title: "Modelagem de gabinete 3D para ESP32 e impressão 3D em STL",
      description: "Case protetor em Fusion 360 com arquivo STL/STEP para impressão 3D.",
      category: "Impressão 3D",
      tags: ["Fusion 360", "Impressão 3D", "STL"],
      published_at_ms: Date.now() - 15 * 60_000,
      proposals_count: 4,
      budget_text: "Aberto",
    });
    expect(enclosure3D.hardDiscard).toBe(false);
    expect(enclosure3D.matchedHint).toBe("cad_3d");

    const art3D = evaluateGuardrails({
      title: "3D Art e animação 3D em Blender para jogo",
      description: "Personagem 3D com rigging e renderização artística.",
      category: "Design 3D",
      tags: ["3D Art", "Blender"],
      published_at_ms: Date.now() - 15 * 60_000,
      proposals_count: 4,
      budget_text: "Aberto",
    });
    expect(art3D.hardDiscard).toBe(true);

    const heavyMech = evaluateGuardrails({
      title: "Análise estrutural FEA no ANSYS e projeto de engrenagens CNC",
      description: "Simulação de elementos finitos e usinagem CNC industrial.",
      category: "Engenharia Mecânica",
      tags: ["ANSYS", "FEA"],
      published_at_ms: Date.now() - 15 * 60_000,
      proposals_count: 2,
      budget_text: "R$ 3.000",
    });
    expect(heavyMech.hardDiscard).toBe(true);
  });

  test("hard-discards non-Portuguese (English/Spanish) jobs and accepts PT-BR with tech loanwords", () => {
    const enJob = evaluateGuardrails({
      title: "Looking for an ESP32 firmware engineer",
      description: "Need custom ESP32 PCB layout and 3D printed enclosure STL for our product.",
      category: "Engenharia",
      tags: ["ESP32", "PCB"],
      published_at_ms: Date.now() - 10 * 60_000,
      proposals_count: 2,
      budget_text: "$500",
    });
    expect(enJob.hardDiscard).toBe(true);
    expect(enJob.discardReason).toContain("PT-BR");

    const esJob = evaluateGuardrails({
      title: "Desarrollo de sistema IoT con ESP32",
      description: "Necesito crear una aplicación web con base de datos y presupuesto fijo.",
      category: "Ingeniería",
      tags: ["ESP32"],
      published_at_ms: Date.now() - 10 * 60_000,
      proposals_count: 1,
      budget_text: "$400",
    });
    expect(esJob.hardDiscard).toBe(true);

    const ptTechJob = evaluateGuardrails({
      title: "Dashboard React TypeScript com API Node e PostgreSQL",
      description: "Precisamos desenvolver um painel web usando React, Next.js e Docker com deploy em VPS.",
      category: "Web & Software",
      tags: ["React", "TypeScript", "API"],
      published_at_ms: Date.now() - 10 * 60_000,
      proposals_count: 3,
      budget_text: "R$ 1.500",
    });
    expect(ptTechJob.hardDiscard).toBe(false);
  });
});

describe("Workana Drop & API Workflow", () => {
  test("parses Workana JSON and HTML payloads", () => {
    const fromJson = parseWorkanaDrop({
      jobs: [
        {
          id: "1001",
          title: "Modelagem 3D SolidWorks para peça CNC",
          description: "Converter desenho em arquivo STEP e STL para impressão 3D.",
          url: "/job/modelagem-3d-solidworks-1001",
          budgetText: "USD 100 - 250",
          bids: "8 propostas",
          tags: ["SolidWorks", "CAD"],
        },
      ],
    });
    expect(fromJson).toHaveLength(1);
    expect(fromJson[0]!.url).toBe("https://www.workana.com/job/modelagem-3d-solidworks-1001");
    expect(fromJson[0]!.proposalsCount).toBe(8);

    const fromHtml = parseWorkanaDrop({
      html: `
        <div class="project-item" data-project-id="wk_html_99">
          <h2><a href="/job/automacao-whatsapp-gemini">Automação WhatsApp com Gemini</a></h2>
          <div class="html-desc">Bot de atendimento com RAG e webhook em Python.</div>
          <span class="values">USD 250 - 500</span>
          <span class="bids">5 propostas</span>
          <div class="skills"><a>Python</a><a>Gemini</a></div>
        </div>
      `,
    });
    expect(fromHtml).toHaveLength(1);
    expect(fromHtml[0]!.externalId).toBe("wk_html_99");
    expect(fromHtml[0]!.tags).toEqual(["Python", "Gemini"]);
  });

  test("handles CORS PNA preflight, /workana-drop ingestion, claim locking, and conflict 409", async () => {
    const { app, db, pipeline } = createTestContext();

    // 1. OPTIONS preflight with Private Network Access header
    const preflightRes = await app.handle(
      new Request("http://localhost:3000/workana-drop", { method: "OPTIONS" }),
    );
    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers.get("access-control-allow-private-network")).toBe("true");
    expect(preflightRes.headers.get("access-control-allow-origin")).toBe("*");

    // 2. Drop one valid Workana job and one CREA trap
    const dropRes = await app.handle(
      new Request("http://localhost:3000/workana-drop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobs: [
            {
              id: "wk_valid_1",
              title: "API Bun + React dashboard + modelo 3D STL",
              description: "Sistema web em TypeScript/React integrado com modelo 3D em Blender para impressão.",
              url: "https://www.workana.com/job/api-bun-react-3d",
              budgetText: "USD 500 - 1.000",
              bids: 4,
              tags: ["TypeScript", "React", "Blender", "3D"],
            },
            {
              id: "wk_crea_1",
              title: "Laudo SPDA com ART e CREA",
              description: "Preciso de engenheiro com CREA ativo para laudo elétrico e ART.",
              url: "https://www.workana.com/job/laudo-spda",
              budgetText: "USD 250",
              bids: 2,
              tags: ["CREA"],
            },
          ],
        }),
      }),
    );

    const dropJson = (await dropRes.json()) as {
      ok: boolean;
      inserted: number;
      jobIds: number[];
    };
    expect(dropJson.ok).toBe(true);
    expect(dropJson.inserted).toBe(2);

    // Run pipeline deterministically (without external network if GEMINI_API_KEY unset)
    await pipeline.processPendingQueue();

    const validJob = db.getJobById(dropJson.jobIds[0]!);
    const creaJob = db.getJobById(dropJson.jobIds[1]!);

    expect(validJob?.status).toBe("approved");
    expect(validJob?.proposal_text).toBeNull();
    expect(creaJob?.status).toBe("discarded");
    expect(creaJob?.discard_source).toBe("guardrail");

    // On-demand proposal generation endpoint
    const genRes = await app.handle(
      new Request(`http://localhost:3000/api/jobs/${validJob!.id}/proposal`, {
        method: "POST",
      }),
    );
    expect(genRes.status).toBe(200);
    const genJson = (await genRes.json()) as { ok: boolean; job: { proposal_text: string } };
    expect(genJson.ok).toBe(true);
    expect(genJson.job.proposal_text).toContain("PET Elétrica UFF");

    // 3. Claim locking by member 1 succeeds; member 2 gets 409 conflict
    const claim1 = await app.handle(
      new Request(`http://localhost:3000/api/jobs/${validJob!.id}/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: "Caio" }),
      }),
    );
    expect(claim1.status).toBe(200);

    const claim2 = await app.handle(
      new Request(`http://localhost:3000/api/jobs/${validJob!.id}/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: "Lucas" }),
      }),
    );
    expect(claim2.status).toBe(409);

    db.close();
  });

  test("parses Freelancer.com API JSON and SSR HTML cards", () => {
    const apiJobs = parseFreelancerApiResponse(
      {
        status: "success",
        result: {
          projects: [
            {
              id: 40847004,
              title: "Dual-Temperature Thermal Reference Prototype",
              status: "active",
              seo_url: "electronics/Dual-Temperature-Thermal-Reference-40847004",
              currency: { code: "USD", sign: "$" },
              description: "ESP32 firmware + KiCad PCB + 3D printed enclosure.",
              type: "fixed",
              time_submitted: 1796223798,
              budget: { minimum: 500, maximum: 1000 },
              bid_stats: { bid_count: 10, bid_avg: 750 },
              upgrades: { sealed: false, NDA: false },
              jobs: [
                { name: "Electronics", category: { name: "Engineering & Science" } },
                { name: "3D Printing", category: { name: "Manufacturing" } },
              ],
            },
          ],
        },
      },
      "esp32",
    );
    expect(apiJobs).toHaveLength(1);
    expect(apiJobs[0]!.platform).toBe("freelancer");
    expect(apiJobs[0]!.externalId).toBe("40847004");
    expect(apiJobs[0]!.proposalsCount).toBe(10);
    expect(apiJobs[0]!.budgetText).toBe("$500–1000 USD");
    expect(apiJobs[0]!.tags).toEqual(["Electronics", "3D Printing"]);

    const ssrJobs = parseFreelancerHtml(
      `
      <div id="project-list" class="JobSearchCard-list">
        <div class="JobSearchCard-item">
          <div class="JobSearchCard-item-inner" data-project-card="true">
            <a class="JobSearchCard-primary-heading-link" href="/projects/3d-design/size-agusta-fuselage-40840001">450-Size Agusta AW109 Fuselage</a>
            <p class="JobSearchCard-primary-description">3D CAD design for fuselage ready for 3D printing in STL.</p>
            <div class="JobSearchCard-primary-hidden">
              <div class="JobSearchCard-primary-price">$91 Average bid</div>
            </div>
            <div class="JobSearchCard-primary-tags">
              <a class="JobSearchCard-primary-tagsLink">3D CAD</a>
              <a class="JobSearchCard-primary-tagsLink">Solidworks</a>
            </div>
          </div>
        </div>
      </div>
      `,
      "3d-modelling",
    );
    expect(ssrJobs).toHaveLength(1);
    expect(ssrJobs[0]!.externalId).toBe("40840001");
    expect(ssrJobs[0]!.tags).toEqual(["3D CAD", "Solidworks"]);
  });

  test("parses Workana live Vue DOM and Upwork Search + SEO DOM + /upwork-drop endpoint", async () => {
    const workanaLive = parseWorkanaDrop({
      html: `
        <div id="projects">
          <div class="project-item js-project">
            <h2 class="project-title">
              <a href="/job/controle-scada-iot">
                <span title="Desenvolvimento de Painel IoT ESP32 e Dashboard Completo">Desenvolvimento de Painel IoT...</span>
              </a>
            </h2>
            <div class="project-main-details hidden-xs small">
              <span class="date">Publicado: Ontem</span>
              <span class="bids">Propostas: 9</span>
            </div>
            <div class="html-desc project-details">
              <div class="text-expander-content">Sistema IoT com ESP32, banco de dados e interface web.</div>
            </div>
            <div class="project-actions">
              <p class="budget h4"><span class="values"><span>USD 500 - 1.000</span></span></p>
            </div>
            <div class="skills">
              <a class="skill label label-info"><h3>IoT</h3></a>
              <a class="skill label label-info"><h3>ESP32</h3></a>
            </div>
          </div>
        </div>
      `,
    });
    expect(workanaLive).toHaveLength(1);
    expect(workanaLive[0]!.title).toBe("Desenvolvimento de Painel IoT ESP32 e Dashboard Completo");
    expect(workanaLive[0]!.proposalsCount).toBe(9);
    expect(workanaLive[0]!.budgetText).toBe("USD 500 - 1.000");
    expect(workanaLive[0]!.tags).toEqual(["IoT", "ESP32"]);

    const upworkHtml = `
      <article class="job-tile" data-test="JobTile" data-ev-job-uid="2120254505643819478">
        <h2 class="job-tile-title">
          <a class="air3-link" data-test="job-tile-title-link UpCLink" href="/jobs/ESP32-PCB-Designer-Needed_~022120254505643819478/">Desenvolvimento de PCB ESP32 com Case 3D</a>
        </h2>
        <small data-test="job-pubilshed-date"><span>Posted 3 hours ago</span></small>
        <ul data-test="JobInfo">
          <li data-test="job-type-label"><strong>Fixed price</strong></li>
          <li data-test="experience-level"><strong>Intermediate</strong></li>
          <li data-test="is-fixed-price"><strong class="rr-mask">$500.00</strong></li>
        </ul>
        <div data-test="UpCLineClamp JobDescription"><p>Precisamos de layout de PCB customizada com ESP32 e gabinete em STL para impressão 3D.</p></div>
        <div data-test="TokenClamp JobAttrs">
          <button data-test="token"><span>ESP32</span></button>
          <button data-test="token"><span>PCB Design</span></button>
        </div>
      </article>
      <section class="job-tile" data-qa="job-tile">
        <h2><a data-qa="job-title" href="/freelance-jobs/apply/cad-enclosure_~019988776655/">3D CAD Enclosure Designer</a></h2>
        <div class="mb-6x">
          <small class="text-muted-on-inverse">Fixed-price</small>
          <small class="text-muted-on-inverse">Posted 1 day ago</small>
        </div>
        <div class="icon-content-grid">
          <div><small data-qa="fixed-price">Fixed price</small><strong>$250</strong></div>
          <div data-qa="expert-level"><strong data-qa="value">Expert</strong></div>
        </div>
        <p data-qa="job-description">SolidWorks 3D modeling for aluminum and 3D printed electronics enclosure.</p>
        <div class="skills-list">
          <span class="air3-token" data-qa="ontology-skill">SolidWorks</span>
          <span class="air3-token" data-qa="legacy-skill">3D Modeling</span>
        </div>
      </section>
    `;

    const { app, db, pipeline } = createTestContext();
    const dropRes = await app.handle(
      new Request("http://localhost:3000/upwork-drop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html: upworkHtml }),
      }),
    );
    const dropJson = (await dropRes.json()) as {
      ok: boolean;
      platform: string;
      totalParsed: number;
      inserted: number;
      jobIds: number[];
    };
    expect(dropJson.ok).toBe(true);
    expect(dropJson.platform).toBe("upwork");
    expect(dropJson.totalParsed).toBe(2);
    expect(dropJson.inserted).toBe(2);

    await pipeline.processPendingQueue();
    const uw1Before = db.getJobById(dropJson.jobIds[0]!);
    const uw2English = db.getJobById(dropJson.jobIds[1]!);
    expect(uw1Before?.status).toBe("approved");
    expect(uw1Before?.proposal_text).toBeNull();
    expect(uw2English?.status).toBe("discarded");
    expect(uw2English?.discard_source).toBe("guardrail");

    const uwGenRes = await app.handle(
      new Request(`http://localhost:3000/api/jobs/${uw1Before!.id}/proposal`, {
        method: "POST",
      }),
    );
    const uwGenJson = (await uwGenRes.json()) as {
      ok: boolean;
      job: { proposal_text: string };
    };
    expect(uwGenJson.ok).toBe(true);
    expect(uwGenJson.job.proposal_text).toContain("Nós, da equipe do PET Elétrica UFF");
    expect(uwGenJson.job.proposal_text).toContain(
      "Atenciosamente, Caio Henrique Oliveira Batista, líder da organização.",
    );
    expect(uwGenJson.job.proposal_text.trim().split(/\s+/).length).toBeLessThanOrEqual(110);

    const userJsRes = await app.handle(
      new Request("http://localhost:3000/scripts/upwork-sync.user.js"),
    );
    expect(userJsRes.status).toBe(200);

    db.close();
  });

  test("ranks jobs with Sniper Conversion formula, +6 Pro bonus, anti-cheat discard, and sort=score", async () => {
    const now = 1_800_000_000_000;

    // 1. Fresh ESP32 + 3D vs 1d ESP32 10 prop vs 20m PWA 64 prop vs 4d KiCad 19 prop
    const gold = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "multi_squad",
      rawFitScore: 0.9,
      rawRoiScore: 0.85,
      proposalsCount: 2,
      interestedCount: 4,
      publishedAtMs: now - 45 * 60_000,
      isExclusive: false,
      clientRating: 5.0,
      nowMs: now,
    });
    const lora1d = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "iot_hardware",
      rawFitScore: 0.9,
      rawRoiScore: 0.85,
      proposalsCount: 10,
      interestedCount: 14,
      publishedAtMs: now - 24 * 3_600_000,
      isExclusive: false,
      clientRating: 5.0,
      nowMs: now,
    });
    const pwaCrowded = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "fullstack",
      rawFitScore: 0.9,
      rawRoiScore: 0.8,
      proposalsCount: 64,
      interestedCount: 68,
      publishedAtMs: now - 20 * 60_000,
      isExclusive: false,
      clientRating: 5.0,
      nowMs: now,
    });
    const kicadOld = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "iot_hardware",
      rawFitScore: 0.7,
      rawRoiScore: 0.65,
      proposalsCount: 19,
      interestedCount: 23,
      publishedAtMs: now - 96 * 3_600_000,
      isExclusive: false,
      clientRating: null,
      nowMs: now,
    });

    expect(gold.finalScore).toBeGreaterThan(lora1d.finalScore);
    expect(lora1d.finalScore).toBeGreaterThan(pwaCrowded.finalScore);
    expect(pwaCrowded.finalScore).toBeGreaterThan(kicadOld.finalScore);
    expect(gold.halfLifeHours).toBe(36);
    expect(pwaCrowded.halfLifeHours).toBe(12);

    // +6 Exclusive Pro bonus
    const excl = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "fullstack",
      rawFitScore: 0.8,
      rawRoiScore: 0.7,
      proposalsCount: 5,
      interestedCount: 6,
      publishedAtMs: now - 30 * 60_000,
      isExclusive: true,
      clientRating: null,
      nowMs: now,
    });
    expect(excl.exclusiveBonus).toBe(6);

    // Upwork neutral competition 0.55 when hidden
    const upworkNeutral = computeRankingScore({
      platform: "upwork",
      matchedProfile: "cad_3d",
      rawFitScore: 0.8,
      rawRoiScore: 0.7,
      proposalsCount: 0,
      interestedCount: 0,
      publishedAtMs: now - 3_600_000,
      isExclusive: false,
      clientRating: null,
      nowMs: now,
    });
    expect(upworkNeutral.competitionScore).toBe(0.55);
    expect(upworkNeutral.effectiveCompetition).toBeNull();

    // Anti-noise damping when fitScore < 0.50
    const lowFit = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "fullstack",
      rawFitScore: 0.25,
      rawRoiScore: 0.6,
      proposalsCount: 0,
      interestedCount: 0,
      publishedAtMs: now,
      isExclusive: true,
      clientRating: 5.0,
      nowMs: now,
    });
    expect(lowFit.exclusiveBonus).toBe(0);
    expect(lowFit.finalScore).toBeLessThan(60);

    // Multi-currency pay parser & pay impact on score
    expect(parsePayToBRL("R$ 2.500,00")).toBe(2500);
    expect(parsePayToBRL("USD 500 - 1.000")).toBe(4350);
    expect(parsePayToBRL("Menos de USD 50")).toBe(203);
    expect(parsePayToBRL("₹600–1500 INR")).toBe(71);

    const highPay = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "fullstack",
      rawFitScore: 0.85,
      rawRoiScore: 0.75,
      proposalsCount: 5,
      interestedCount: 8,
      publishedAtMs: now - 3_600_000,
      isExclusive: false,
      clientRating: 5.0,
      budgetText: "R$ 4.000",
      nowMs: now,
    });
    const lowPay = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "fullstack",
      rawFitScore: 0.85,
      rawRoiScore: 0.75,
      proposalsCount: 5,
      interestedCount: 8,
      publishedAtMs: now - 3_600_000,
      isExclusive: false,
      clientRating: 5.0,
      budgetText: "R$ 100",
      nowMs: now,
    });
    expect(highPay.payScore).toBeGreaterThan(lowPay.payScore);
    expect(highPay.finalScore).toBeGreaterThan(lowPay.finalScore);

    // Lower priority of standalone 3D printing vs Engineering & Dev at equal fit/age/pay
    const engScore = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "iot_hardware",
      rawFitScore: 0.75,
      rawRoiScore: 0.7,
      proposalsCount: 4,
      interestedCount: 6,
      publishedAtMs: now - 3_600_000,
      isExclusive: false,
      clientRating: null,
      budgetText: "R$ 1.000",
      nowMs: now,
    });
    const devScore = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "fullstack",
      rawFitScore: 0.75,
      rawRoiScore: 0.7,
      proposalsCount: 4,
      interestedCount: 6,
      publishedAtMs: now - 3_600_000,
      isExclusive: false,
      clientRating: null,
      budgetText: "R$ 1.000",
      nowMs: now,
    });
    const cad3dScore = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "cad_3d",
      rawFitScore: 0.75,
      rawRoiScore: 0.7,
      proposalsCount: 4,
      interestedCount: 6,
      publishedAtMs: now - 3_600_000,
      isExclusive: false,
      clientRating: null,
      budgetText: "R$ 1.000",
      nowMs: now,
    });
    expect(engScore.finalScore).toBeGreaterThan(devScore.finalScore);
    expect(devScore.finalScore).toBeGreaterThan(cad3dScore.finalScore);

    // Cheat/hack hard discard
    const cheatEval = evaluateGuardrails({
      title: "Desenvolver cheat aimbot para jogo FPS com bypass Vanguard",
      description: "Preciso de wallhack e mod menu em C++.",
      category: "Software",
      tags: ["C++"],
      published_at_ms: now,
      proposals_count: 1,
      budget_text: "R$ 1.500",
    });
    expect(cheatEval.hardDiscard).toBe(true);

    // API sort=score returns highest rank_score first even if older
    const { app, db, pipeline } = createTestContext();
    db.upsertScrapedJob({
      platform: "99freelas",
      externalId: "crowded_new",
      title: "App web React TypeScript dashboard",
      description: "Dashboard React e Node API REST com PostgreSQL.",
      url: "https://www.99freelas.com.br/project/crowded-1",
      bidUrl: "https://www.99freelas.com.br/project/bid/crowded-1",
      category: "Web",
      level: "Intermediário",
      tags: ["React", "TypeScript", "Node"],
      budgetText: "R$ 900",
      publishedAtMs: Date.now() - 10 * 60_000,
      expiresAtMs: null,
      proposalsCount: 75,
      interestedCount: 90,
      isExclusive: false,
      clientRating: 4.0,
      clientReviews: 1,
    });
    db.upsertScrapedJob({
      platform: "99freelas",
      externalId: "eng_sweet",
      title: "Protótipo IoT ESP32 LoRa HX711 + Case 3D Fusion 360",
      description: "Firmware ESP32 MQTT e gabinete 3D STL STEP para impressão 3D.",
      url: "https://www.99freelas.com.br/project/eng-2",
      bidUrl: "https://www.99freelas.com.br/project/bid/eng-2",
      category: "Engenharia",
      level: "Avançado",
      tags: ["ESP32", "IoT", "Modelagem 3D", "Fusion 360"],
      budgetText: "R$ 2.500",
      publishedAtMs: Date.now() - 120 * 60_000,
      expiresAtMs: null,
      proposalsCount: 3,
      interestedCount: 5,
      isExclusive: true,
      clientRating: 5.0,
      clientReviews: 4,
    });

    await pipeline.processPendingQueue();

    const sortedRes = await app.handle(
      new Request("http://localhost:3000/api/jobs?status=approved&sort=score"),
    );
    const sortedJson = (await sortedRes.json()) as {
      jobs: Array<{ external_id: string; rank_score: number }>;
    };
    expect(sortedJson.jobs.length).toBe(2);
    expect(sortedJson.jobs[0]!.external_id).toBe("eng_sweet");
    expect(sortedJson.jobs[0]!.rank_score).toBeGreaterThan(
      sortedJson.jobs[1]!.rank_score,
    );

    db.close();
  });

  test("weighs ROI (22%) above Recency (8%) and computes competition-aware fair pricing", () => {
    const now = 1_800_000_000_000;

    // 1. ROI (22%) beats Recency (8%): 36h high-ROI beats 10m low-ROI with identical fit, competition, pay
    const highRoiOlder = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "fullstack",
      rawFitScore: 0.8,
      rawRoiScore: 0.95,
      proposalsCount: 4,
      interestedCount: 6,
      publishedAtMs: now - 36 * 3_600_000,
      isExclusive: false,
      clientRating: 4.8,
      budgetText: "R$ 1.200",
      nowMs: now,
    });
    const lowRoiBrandNew = computeRankingScore({
      platform: "99freelas",
      matchedProfile: "fullstack",
      rawFitScore: 0.8,
      rawRoiScore: 0.25,
      proposalsCount: 4,
      interestedCount: 6,
      publishedAtMs: now - 10 * 60_000,
      isExclusive: false,
      clientRating: 4.8,
      budgetText: "R$ 1.200",
      nowMs: now,
    });
    expect(highRoiOlder.roiScore).toBeGreaterThan(lowRoiBrandNew.roiScore);
    expect(highRoiOlder.finalScore).toBeGreaterThan(lowRoiBrandNew.finalScore);

    // 2. Competitive pricing curve: low vs high dispute, floor protection, and Pro exclusivity
    const lowDispute = computeCompetitivePricing({
      platform: "99freelas",
      matchedProfile: "iot_hardware",
      proposalsCount: 2,
      interestedCount: 3,
      isExclusive: false,
      explicitPayBRL: 1500,
      effectiveCompetition: 2.25,
    });
    const highDispute = computeCompetitivePricing({
      platform: "99freelas",
      matchedProfile: "iot_hardware",
      proposalsCount: 28,
      interestedCount: 40,
      isExclusive: false,
      explicitPayBRL: 1500,
      effectiveCompetition: 31,
    });
    const exclusiveSameDispute = computeCompetitivePricing({
      platform: "99freelas",
      matchedProfile: "iot_hardware",
      proposalsCount: 28,
      interestedCount: 40,
      isExclusive: true,
      explicitPayBRL: 1500,
      effectiveCompetition: 31,
    });

    expect(lowDispute.strategy).toBe("full_margin");
    expect(highDispute.strategy).toBe("saturated_caution");
    expect(highDispute.recommendedBidBRL).toBeLessThan(lowDispute.recommendedBidBRL);
    expect(highDispute.discountPct).toBeGreaterThan(15);
    expect(highDispute.recommendedBidBRL).toBeGreaterThanOrEqual(highDispute.floorBRL);
    expect(exclusiveSameDispute.competitionMultiplier).toBeGreaterThan(
      highDispute.competitionMultiplier,
    );

    const lowBudgetWarn = computeCompetitivePricing({
      platform: "99freelas",
      matchedProfile: "iot_hardware",
      proposalsCount: 5,
      interestedCount: 8,
      isExclusive: false,
      explicitPayBRL: 200,
      effectiveCompetition: 5.75,
    });
    expect(lowBudgetWarn.belowFloorWarning).toBe(true);
    expect(highRoiOlder.pricing).toBeDefined();
    expect(highRoiOlder.pricing!.recommendedBidBRL).toBeLessThanOrEqual(
      highRoiOlder.pricing!.fairMarketBRL,
    );
  });
});
