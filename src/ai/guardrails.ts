import type {
  GuardrailEvaluation,
  JobRecord,
  MatchedProfile,
} from "../types.ts";
import { parsePayToBRL } from "./scoring.ts";

export function isPortugueseText(text: string): boolean {
  const clean = text
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\b[\w.-]+\.(?:com|net|org|io|br|dev|app|ai)\b/gi, " ")
    .trim();
  if (!clean) return false;

  const ptDiacritics =
    (clean.match(/[ãõ]/gi) ?? []).length * 2 +
    (clean.match(/[çáéíóúâêôà]/gi) ?? []).length;

  const ptWords = (
    clean.match(
      /\b(?:n[ãa]o|com|em|um|uma|uns|umas|das|dos|nas|nos|ao|aos|pelo|pela|pelos|pelas|esse|essa|isso|este|esta|isto|seu|sua|seus|suas|nosso|nossa|nossos|nossas|meu|minha|preciso|precisamos|precisando|precisa|procuro|procuramos|busco|buscamos|quero|queremos|querendo|estou|estamos|tenho|temos|desenvolver|desenvolvimento|projeto|projetos|solu[çc][ãa]o|solu[çc][õo]es|automa[çc][ãa]o|integra[çc][ãa]o|impress[ãa]o|or[çc]amento|eletr[ôo]nico|eletr[ôo]nica|tamb[ée]m|j[áa]|ser[áa]|est[áa]|est[ãa]o|fazer|feito|feita|criar|cria[çc][ãa]o|atualiza[çc][ãa]o|manuten[çc][ãa]o|configura[çc][ãa]o|instala[çc][ãa]o|otimiza[çc][ãa]o|aplicativo|entreg[áa]vel|arquivos|arquivo|painel|gabinete|c[óo]digo|usu[áa]rio|usu[áa]rios|ol[áa]|obrigado|obrigada|voc[êe]|voc[êe]s|atrav[ée]s|servi[çc]o|servi[çc]os|funcionalidade|funcionalidades|necess[áa]rio|necess[áa]ria|alterar|altera[çc][ãa]o|corrigir|corre[çc][ãa]o|conectar|ajustar|ajuste|ajustes|montar|placa|esquem[áa]tico|prot[óo]tipo)\b/gi,
    ) ?? []
  ).length;

  const ptSoftWords = (
    clean.match(
      /\b(?:para|que|de|da|sistema|dados|prazo|cliente|empresa|sobre|entre|apenas)\b/gi,
    ) ?? []
  ).length;

  const enWords = (
    clean.match(
      /\b(?:the|and|for|with|need|needed|looking|build|building|develop|developer|development|engineer|engineering|designer|designing|project|projects|using|must|have|should|would|will|this|that|these|those|from|your|our|you|are|we|they|want|wanted|create|creating|custom|enclosure|printed|required|requires|experience|budget|hourly|fixed|price|please|hello|years|work|working|into|about|which|who|what|when|where)\b/gi,
    ) ?? []
  ).length;

  const esSignals =
    (clean.match(/[ñ¿¡]/gi) ?? []).length * 3 +
    (clean.match(/\b\p{L}+(?:ci[óo]n|si[óo]n)\b/giu) ?? []).length * 2 +
    (
      clean.match(
        /\b(?:necesito|necesitamos|proyecto|proyectos|desarrollo|desarrollar|desarrollador|dise[ñn]o|dise[ñn]ar|aplicaci[óo]n|presupuesto|impresi[óo]n|electr[óo]nica|electr[óo]nico|quiero|queremos|tengo|tenemos|estoy|estamos|muy|gracias|hola|desde|hacia|hasta|pero|porque|unos|unas|los|las|del|con|una|sin|mediante|hacer|trabajo|plataforma)\b/gi,
      ) ?? []
    ).length;

  const ptScore = ptDiacritics + ptWords * 2;
  if (enWords >= 2 && enWords * 2 >= ptScore + ptSoftWords) {
    return false;
  }
  if (esSignals >= 2 && esSignals * 2 >= ptScore) {
    return false;
  }
  return ptScore >= 1 || (ptSoftWords >= 2 && enWords === 0 && esSignals === 0);
}

interface DiscardRule {
  pattern: RegExp;
  reason: string;
}

const CREA_AND_COMPLIANCE_RULES: DiscardRule[] = [
  {
    pattern: /\bA\.?R\.?T\.?\b/,
    reason: "Exige emissão/assinatura de ART (atividade privativa de profissional registrado no CREA).",
  },
  {
    pattern: /(?:emiss[ãa]o|emitir|assinar|assinatura|recolher|com|exige|necessita|sem)\s+(?:de\s+)?art\b|anota[çc][ãa]o de responsabilidade t[ée]cnica/i,
    reason: "Exige emissão/assinatura de ART (atividade privativa de profissional registrado no CREA).",
  },
  {
    pattern: /\bR\.?R\.?T\.?\b|\bT\.?R\.?T\.?\b|registro de responsabilidade t[ée]cnica|termo de responsabilidade t[ée]cnica/i,
    reason: "Exige RRT/TRT (registro profissional CAU/CFT).",
  },
  {
    pattern: /\bcrea\b|engenheiro\s+(?:eletricista|civil|mec[âa]nico|de seguran[çc]a)?\s*(?:habilitado|registrado|ativo|com registro)|respons[áa]vel t[ée]cnico/i,
    reason: "Exige registro ativo ou assinatura de responsável técnico no CREA.",
  },
  {
    pattern: /\b(?:ltcat|pcmso|pgr|ppra)\b|nr-?10|nr-?12|nr-?35|laudo\s+(?:t[ée]cnico|el[ée]trico|de\s+aterramento|spda|de\s+insalubridade|de\s+periculosidade)/i,
    reason: "Trata-se de laudo normativo / segurança do trabalho (PGR/PCMSO/LTCAT/NR) fora do escopo.",
  },
  {
    pattern: /projeto\s+el[ée]trico\s+(?:predial|residencial|comercial|industrial|executivo|luminot[ée]cnico|de\s+inc[êe]ndio)|projeto\s+(?:hidrossanit[áa]rio|estrutural|arquitet[ôo]nico)|aprova[çc][ãa]o\s+(?:na|junto\s+[àa])\s+concession[áa]ria|padr[ãa]o\s+de\s+entrada|subesta[çc][ãa]o\s+el[ée]trica|spda|para-?raios|elevador\s+residencial/i,
    reason: "Projeto executivo predial/estrutural/concessionária ou SPDA sujeito a habilitação legal (CREA/CAU).",
  },
  {
    pattern: /\bpe\s+stamp\b|licensed\s+professional\s+engineer|structural\s+stamp|permit\s+drawings|building\s+permit\s+sign-?off|stamped\s+(?:drawings|plans)/i,
    reason: "Exige selo profissional licenciado (PE Stamp / Permit Drawings) equivalente a responsabilidade CREA.",
  },
];

const ACADEMIC_FRAUD_RULES: DiscardRule[] = [
  {
    pattern: /(?:fazer|elaborar|escrever|desenvolver)\s+(?:meu|um)?\s*(?:tcc|monografia|disserta[çc][ãa]o|tese|artigo\s+cient[íi]fico|prova\b|exame\b|trabalho\s+acad[êe]mico)|trabalho\s+da\s+faculdade/i,
    reason: "Atividade acadêmica/TCC para terceiros (vedada pelos termos da plataforma e postura ética do grupo).",
  },
  {
    pattern: /(?:do|complete|write|solve|finish)\s+(?:my|this)\s+(?:homework|assignment|exam|quiz|thesis|dissertation|capstone\s+paper)/i,
    reason: "Academic homework/thesis completion request (prohibited by platform terms).",
  },
];

const CHEAT_AND_ABUSE_RULES: DiscardRule[] = [
  {
    pattern: /\b(?:aimbot|wallhack|triggerbot|spinbot|mod\s*menu|game\s*cheat|cheat\s+(?:de|para)\s+jogos?|hack\s+para\s+(?:jogo|game|valorant|cs2|csgo|fortnite|lol|free\s*fire|roblox)|burlar\s+anti-?cheat|bypass\s+(?:vanguard|eac|battleye|anti-?cheat)|memory\s+injection\s+(?:game|cheat)|crackear|invas[ãa]o\s+de\s+conta|phishing)\b/i,
    reason: "Cheat de jogo, bypass de anti-cheat ou atividade ilícita (fora da política ética do coletivo).",
  },
];

const NON_SCOPE_3D_AND_MECH_RULES: DiscardRule[] = [
  {
    pattern: /\b(?:3d\s+animation|anima[çc][ãa]o\s+3d|motion\s+graphics|\bvfx\b|rigging|character\s+model(?:ing|ling)|personagem\s+3d|escultura\s+3d|sculpting|3d\s+art|game\s+art|pixel[\s-]art|archviz|maquete\s+eletr[ôo]nica|render\s+(?:arquitet[ôo]nico|art[íi]stico|publicit[áa]rio|fotorrealista)|godot|unity\s*3d|unreal\s+engine|blender\s+animation)\b/i,
    reason: "Animação 3D, arte/personagens, jogos 3D ou ArchViz (nosso 3D é apenas impressão 3D e gabinetes de engenharia).",
  },
  {
    pattern: /\b(?:elementos\s+finitos|\bfea\b|\bcfd\b|ansys|solidworks\s+simulation|usinagem\s+cnc|torno\s+cnc|projeto\s+mec[âa]nico\s+de\s+m[áa]quina|engrenage(?:m|ns)|transmiss[ãa]o\s+mec[âa]nica|hidr[áa]ulica\s+industrial|pneum[áa]tica\s+industrial|fuselage|fuselagem|mecanismo\s+de\s+rel[óo]gio|watch\s+movement)\b/i,
    reason: "Engenharia mecânica pesada/estrutural/FEA/CNC (fora do escopo de elétrica/eletrônica e impressão 3D).",
  },
];

const OBSCURE_PROPRIETARY_PATTERNS: RegExp[] = [
  /\b(?:sap\s+abap|totvs|protheus|advpl|fluig|cobol|oracle\s+forms|mainframe|delphi\s*[567]|winthor|sankhya|microsiga)\b/i,
  /\b(?:wordpress|elementor|woocommerce|wix|shopify\s+theme)\b/i,
];

const PROFILE_KEYWORDS: Record<
  Exclude<MatchedProfile, "multi_squad" | "none">,
  string[]
> = {
  fullstack: [
    "react",
    "next.js",
    "nextjs",
    "react native",
    "expo",
    "typescript",
    "javascript",
    "node",
    "bun",
    "elysia",
    "python",
    "fastapi",
    "django",
    "api",
    "rest",
    "saas",
    "dashboard",
    "pwa",
    "web",
    "mobile",
    "app",
    "aplicativo",
    "landing page",
    "sistema",
    "postgres",
    "sqlite",
    "mongodb",
    "mysql",
    "full stack",
    "fullstack",
    "full-stack",
    "backend",
    "frontend",
    "web app",
  ],
  ai_automation: [
    "ia",
    "ai",
    "inteligência artificial",
    "artificial intelligence",
    "gemini",
    "openai",
    "gpt",
    "llm",
    "rag",
    "agente",
    "agent",
    "chatbot",
    "whatsapp",
    "telegram",
    "discord",
    "automação",
    "automacao",
    "automation",
    "scraping",
    "web scraping",
    "scraper",
    "crawler",
    "playwright",
    "puppeteer",
    "webhook",
    "n8n",
    "zapier",
    "planilha",
    "python",
    "visão computacional",
    "computer vision",
    "ocr",
  ],
  iot_hardware: [
    "esp32",
    "esp8266",
    "arduino",
    "stm32",
    "raspberry",
    "iot",
    "embarcado",
    "embarcados",
    "embedded",
    "firmware",
    "pcb",
    "pcb design",
    "pci",
    "esquemático",
    "schematic",
    "kicad",
    "easyeda",
    "altium",
    "sensor",
    "hx711",
    "célula de carga",
    "load cell",
    "lora",
    "mqtt",
    "ble",
    "bluetooth",
    "modbus",
    "rs485",
    "eletrônica",
    "eletronica",
    "electronics",
    "protótipo",
    "prototipo",
    "prototype",
    "clp",
    "plc",
    "microcontrolador",
    "microcontroller",
  ],
  cad_3d: [
    "impressão 3d",
    "impressao 3d",
    "3d printing",
    "3d printed",
    "stl",
    "step",
    "3mf",
    "gabinete",
    "enclosure",
    "case",
    "suporte 3d",
    "prototipagem 3d",
    "fusion 360",
    "fusion360",
    "autocad",
    "modelagem 3d",
    "3d modeling",
    "3d modelling",
    "3d cad",
    "cad",
  ],
};

export function extractBudgetNumeric(text: string): number | null {
  return parsePayToBRL(text);
}

function buildHardDiscard(
  reason: string,
  job: Pick<
    JobRecord,
    "published_at_ms" | "proposals_count" | "budget_text"
  >,
  haystack: string,
  nowMs: number,
): GuardrailEvaluation {
  return {
    hardDiscard: true,
    discardReason: reason,
    matchedHint: "none",
    heuristicConfidence: 0,
    heuristicFitScore: 0,
    heuristicRoiScore: 0,
    isObscureProprietary: false,
    detectedKeywords: [],
    ageMinutes: Math.max(0, Math.round((nowMs - job.published_at_ms) / 60000)),
    competitionBand:
      job.proposals_count <= 5
        ? "low"
        : job.proposals_count <= 20
          ? "medium"
          : "high",
    extractedBudgetBRL: extractBudgetNumeric(
      `${job.budget_text || ""}\n${haystack}`,
    ),
  };
}

export function evaluateGuardrails(
  job: Pick<
    JobRecord,
    | "title"
    | "description"
    | "category"
    | "tags"
    | "published_at_ms"
    | "proposals_count"
    | "budget_text"
  >,
  nowMs: number = Date.now(),
): GuardrailEvaluation {
  const haystack = [
    job.title,
    job.category || "",
    job.tags.join(" "),
    job.description,
  ].join("\n");

  for (const rule of [
    ...CREA_AND_COMPLIANCE_RULES,
    ...ACADEMIC_FRAUD_RULES,
    ...CHEAT_AND_ABUSE_RULES,
    ...NON_SCOPE_3D_AND_MECH_RULES,
  ]) {
    if (rule.pattern.test(haystack)) {
      return buildHardDiscard(rule.reason, job, haystack, nowMs);
    }
  }

  if (!isPortugueseText(`${job.title}\n${job.description}`)) {
    return buildHardDiscard(
      "Vaga fora do idioma Português (PT-BR) — modo apenas PT-BR ativo.",
      job,
      haystack,
      nowMs,
    );
  }

  const lower = haystack.toLowerCase();
  const scores: Record<Exclude<MatchedProfile, "multi_squad" | "none">, number> = {
    fullstack: 0,
    ai_automation: 0,
    iot_hardware: 0,
    cad_3d: 0,
  };
  const matchedKeywords = new Set<string>();

  for (const [profile, keywords] of Object.entries(PROFILE_KEYWORDS) as Array<
    [Exclude<MatchedProfile, "multi_squad" | "none">, string[]]
  >) {
    for (const kw of keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(?:^|[^a-záàâãéêíóôõúç0-9])${escaped}(?:$|[^a-záàâãéêíóôõúç0-9])`, "i");
      if (re.test(lower)) {
        scores[profile] += 1;
        matchedKeywords.add(kw);
      }
    }
  }

  const ranked = (Object.entries(scores) as Array<[Exclude<MatchedProfile, "multi_squad" | "none">, number]>)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  let matchedHint: MatchedProfile = "none";
  if (ranked.length >= 2 && ranked[0]![1] >= 2 && ranked[1]![1] >= 2) {
    matchedHint = "multi_squad";
  } else if (ranked.length > 0) {
    matchedHint = ranked[0]![0];
  }

  const isObscureProprietary = OBSCURE_PROPRIETARY_PATTERNS.some((p) =>
    p.test(haystack),
  );

  const totalHits = ranked.reduce((acc, [, c]) => acc + c, 0);
  const ageMinutes = Math.max(0, Math.round((nowMs - job.published_at_ms) / 60000));
  const competitionBand =
    job.proposals_count <= 5
      ? "low"
      : job.proposals_count <= 20
        ? "medium"
        : "high";

  let confidence = Math.min(0.92, 0.32 + totalHits * 0.11);
  if (totalHits === 0) confidence = 0.2;
  if (ageMinutes <= 30) confidence = Math.min(0.96, confidence + 0.06);
  if (competitionBand === "low") confidence = Math.min(0.96, confidence + 0.05);
  if (job.proposals_count > 60) confidence = Math.max(0.15, confidence - 0.12);

  let fitScore = totalHits === 0 ? 0.18 : Math.min(0.94, 0.45 + totalHits * 0.09);
  if (matchedHint === "iot_hardware" || matchedHint === "multi_squad") {
    fitScore = Math.min(0.96, fitScore + 0.06);
  } else if (matchedHint === "cad_3d") {
    fitScore = Math.min(0.72, Math.max(0.35, fitScore - 0.1));
  }
  if (isObscureProprietary) {
    fitScore = Math.min(fitScore, 0.35);
    confidence = Math.min(confidence, 0.45);
  }

  const extractedBudgetBRL = extractBudgetNumeric(
    `${job.budget_text || ""}\n${haystack}`,
  );
  let roiScore = 0.62;
  if (extractedBudgetBRL !== null) {
    if (extractedBudgetBRL >= 2000) roiScore = 0.9;
    else if (extractedBudgetBRL >= 800) roiScore = 0.78;
    else if (extractedBudgetBRL < 250) roiScore = 0.4;
  } else if (matchedHint === "multi_squad" || matchedHint === "iot_hardware") {
    roiScore = 0.78;
  }

  return {
    hardDiscard: false,
    discardReason: null,
    matchedHint,
    heuristicConfidence: Number(confidence.toFixed(2)),
    heuristicFitScore: Number(fitScore.toFixed(2)),
    heuristicRoiScore: Number(roiScore.toFixed(2)),
    isObscureProprietary,
    detectedKeywords: Array.from(matchedKeywords).slice(0, 10),
    ageMinutes,
    competitionBand,
    extractedBudgetBRL,
  };
}

export function buildHeuristicProposalPreview(
  job: JobRecord,
  evalResult: GuardrailEvaluation,
  collectiveName: string,
): {
  proposalText: string;
  estimatedMinBRL: number;
  estimatedMaxBRL: number;
  estimatedDays: number;
  suggestedSquad: string[];
  technicalHook: string;
  clarifyingQuestions: string[];
} {
  const kwList =
    evalResult.detectedKeywords.length > 0
      ? evalResult.detectedKeywords.slice(0, 4).join(", ")
      : job.category || "a stack solicitada";

  const squadMap: Record<MatchedProfile, string[]> = {
    fullstack: ["Squad Full-Stack (2 devs)", "Revisão de Arquitetura"],
    ai_automation: ["Squad IA & Automação (2 devs)", "Integrações/APIs"],
    iot_hardware: ["Squad Hardware/Firmware (ESP32/PCB)", "Integração Cloud"],
    cad_3d: ["Squad CAD & Modelagem 3D", "Preparação/Prototipagem"],
    multi_squad: ["Squad Hardware/3D", "Squad Software & IA"],
    none: ["Núcleo Técnico Geral"],
  };

  const baseBudget = evalResult.extractedBudgetBRL ?? (evalResult.matchedHint === "cad_3d" ? 450 : 900);
  const minBRL = Math.max(200, Math.round(baseBudget * 0.85));
  const maxBRL = Math.max(minBRL + 150, Math.round(baseBudget * 1.4));
  const days = evalResult.matchedHint === "cad_3d" ? 4 : 7;

  const proposalText = [
    `Nós, da equipe do ${collectiveName}, analisamos o escopo de "${job.title}" e já desenhamos uma abordagem direta usando ${kwList} para entregar uma solução estável e bem estruturada.`,
    `Por atuarmos como núcleo multidisciplinar com 6 integrantes da Engenharia Elétrica (UFF), dividimos as frentes em paralelo para acelerar a entrega sem abrir mão de testes e documentação clara.`,
    `Para fecharmos o orçamento e o cronograma exatos hoje mesmo, dois pontos rápidos: já existe algum código/protótipo ou referência visual inicial, e qual é o prazo ideal para colocarmos a primeira versão em operação?`,
  ].join("\n\n");

  return {
    proposalText,
    estimatedMinBRL: minBRL,
    estimatedMaxBRL: maxBRL,
    estimatedDays: days,
    suggestedSquad: squadMap[evalResult.matchedHint],
    technicalHook: `Prévia local (configure GEMINI_API_KEY para Sniper IA completo) — match em ${kwList}`,
    clarifyingQuestions: [
      "Já existe código, modelo 3D ou referência técnica inicial?",
      "Qual o prazo-alvo para o primeiro entregável funcional?",
    ],
  };
}
