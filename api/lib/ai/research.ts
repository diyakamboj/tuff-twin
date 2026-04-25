import { generateObject } from 'ai';
import { mistral } from '@ai-sdk/mistral';
import { z } from 'zod';
import type { PatientProfile } from '@/lib/schemas/patient';
import {
  RawResearchEvidenceSchema,
  type RawResearchEvidence,
  type ResearchEvidence,
} from '@/lib/schemas/research-evidence';

type ResearchInputs = {
  profile: PatientProfile;
  scenario: string;
  pubmed: any[];
  clinicalTrials: any[];
  europepmc: any[];
  semanticScholar: any[];
};

const MAX_ABSTRACT_CHARS = 900;
const MAX_PUBMED = 5;
const MAX_EUROPEPMC = 3;
const MAX_SEMANTIC = 3;
const MAX_TRIALS = 2;

function confidenceLevel(score: number): 'low' | 'moderate' | 'high' {
  if (score >= 70) return 'high';
  if (score >= 45) return 'moderate';
  return 'low';
}

function truncate(value: string | undefined | null, max = MAX_ABSTRACT_CHARS) {
  if (!value) return '';
  const clean = String(value).replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}...` : clean;
}

function dedupeCitations(citations: any[]) {
  const seen = new Set<string>();

  return citations.filter((c) => {
    const titleKey = c.title?.toLowerCase().trim();
    const idKey =
      c.sourceId?.startsWith('PMID:') || c.sourceId?.startsWith('EPMC:')
        ? c.sourceId.replace('EPMC:', 'PMID:')
        : undefined;

    const key = idKey || titleKey;

    if (!key) return true;
    if (seen.has(key)) return false;

    seen.add(key);
    return true;
  });
}

const normalizeSourceIds = (ids: string[]) => {
  const seen = new Set<string>();

  return ids.filter((id) => {
    const normalized = id.replace('EPMC:', 'PMID:');

    if (seen.has(normalized)) return false;

    seen.add(normalized);
    return true;
  });
};

function computeResearchConfidence(
  evidence: Omit<ResearchEvidence, 'confidence' | 'summary'>
) {
  let score = 25;
  const reasons: string[] = [];

  const hasPubMed = evidence.citations.some((c) => c.sourceType === 'PubMed');
  const hasEurope = evidence.citations.some((c) => c.sourceType === 'EuropePMC');
  const hasTrials = evidence.citations.some(
    (c) => c.sourceType === 'ClinicalTrials'
  );
  const hasSemanticScholar = evidence.citations.some(
    (c) => c.sourceType === 'SemanticScholar'
  );

  if (hasPubMed) {
    score += 20;
    reasons.push('Peer-reviewed PubMed literature present.');
  }

  if (hasEurope) {
    score += 8;
    reasons.push('EuropePMC literature present.');
  }

  if (hasSemanticScholar) {
    score += 6;
    reasons.push('Semantic Scholar literature metadata present.');
  }

  if (hasTrials) {
    score += 5;
    reasons.push('Clinical trials provide investigational context.');
  }

  if (evidence.findings.length >= 3) {
    score += 8;
    reasons.push('Multiple findings synthesized.');
  }

  const moderate = evidence.findings.filter(
    (f) => f.strength === 'moderate'
  ).length;

  if (moderate > 0) {
    score += 6;
    reasons.push('Moderate strength evidence present.');
  }

  const uncertainRatio =
    evidence.findings.filter(
      (f) => f.evidenceDirection === 'uncertain' || f.strength === 'low'
    ).length / (evidence.findings.length || 1);

  if (uncertainRatio > 0.6) {
    score -= 12;
    reasons.push('Majority of evidence is uncertain.');
  }

  if (evidence.cautions.length > 0) {
    score -= 6;
    reasons.push('Cautions reduce confidence.');
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  return {
    score,
    level: confidenceLevel(score),
    reasons,
  };
}

function enrichCitationsWithMetadata(
  evidence: RawResearchEvidence,
  inputs: ResearchInputs
) {
  return evidence.citations.map((citation) => {
    // --- PUBMED ---
    if (citation.sourceType === 'PubMed') {
      const pmid = citation.sourceId.replace('PMID:', '');
      const paper = inputs.pubmed.find((p) => String(p.pmid) === pmid);

      let abstract = paper?.abstract;

      // 🔥 fallback 1: EuropePMC
      if (!abstract) {
        const epmc = inputs.europepmc.find(
          (e) => String(e.id) === pmid
        );
        abstract = epmc?.abstract;
      }

      // 🔥 fallback 2: Semantic Scholar (match by PubMed ID or title)
      if (!abstract) {
        const normalize = (str?: string) =>
          str?.toLowerCase().replace(/[^a-z0-9]/g, '');
        
        const citationTitle = normalize(citation.title);
        
        const s2 = inputs.semanticScholar.find((s) => {
          const sTitle = normalize(s.title);
        
          // 🔥 strong fuzzy match (partial overlap)
          return (
            (s.externalIds?.PubMed === pmid) ||
            (sTitle && citationTitle && (
              sTitle.includes(citationTitle.slice(0, 30)) ||
              citationTitle.includes(sTitle.slice(0, 30))
            ))
          );
        });
        abstract = s2?.abstract;
      }

      return {
        ...citation,
        abstract: truncate(
          paper?.abstract ??
          citation.abstract ??
          'Abstract not available for this source.'
        ),
      };
    }

    // --- EUROPE PMC ---
    if (citation.sourceType === 'EuropePMC') {
      const id = citation.sourceId.replace('EPMC:', '');
      const paper = inputs.europepmc.find((p) => String(p.id) === id);

      return {
        ...citation,
        abstract: truncate(paper?.abstract ?? citation.abstract),
      };
    }

    // --- SEMANTIC SCHOLAR ---
    if (citation.sourceType === 'SemanticScholar') {
      const id = citation.sourceId.replace('S2:', '');
      const paper = inputs.semanticScholar.find((p) => p.paperId === id);

      return {
        ...citation,
        title: paper?.title ?? citation.title,
        year: paper?.year ?? citation.year,
        url: paper?.url ?? citation.url,
        abstract: truncate(paper?.abstract ?? citation.abstract),
        authors: paper?.authors ?? citation.authors,
        venue: paper?.venue ?? citation.venue,
      };
    }

    return citation;
  });
}

function buildSourceText(inputs: ResearchInputs, compact = false) {
  const pubmedText = inputs.pubmed
    .slice(0, compact ? 3 : MAX_PUBMED)
    .map(
      (p) => `SOURCE ID: PMID:${p.pmid}
TITLE: ${p.title}
YEAR: ${p.year ?? ''}
URL: ${p.url ?? ''}
ABSTRACT: ${compact ? '' : truncate(p.abstract)}`
    )
    .join('\n\n');

  const trialsText = inputs.clinicalTrials
    .slice(0, MAX_TRIALS)
    .map(
      (t) => `SOURCE ID: NCT:${t.nctId}
TITLE: ${t.title}
STATUS: ${t.status ?? ''}
PHASE: ${Array.isArray(t.phase) ? t.phase.join(', ') : ''}
SUMMARY: ${compact ? '' : truncate(t.summary, 500)}`
    )
    .join('\n\n');

  const europeText = inputs.europepmc
    .slice(0, compact ? 2 : MAX_EUROPEPMC)
    .map(
      (e) => `SOURCE ID: EPMC:${e.id}
TITLE: ${e.title}
YEAR: ${e.year ?? ''}
URL: ${e.url ?? ''}
ABSTRACT: ${compact ? '' : truncate(e.abstract)}`
    )
    .join('\n\n');

  const semanticText = inputs.semanticScholar
    .slice(0, compact ? 2 : MAX_SEMANTIC)
    .map(
      (s) => `SOURCE ID: S2:${s.paperId}
TITLE: ${s.title}
YEAR: ${s.year ?? ''}
URL: ${s.url ?? ''}
VENUE: ${s.venue ?? ''}
AUTHORS: ${s.authors?.slice(0, 8).join(', ') ?? ''}
ABSTRACT: ${compact ? '' : truncate(s.abstract)}
PUBMED ID: ${s.externalIds?.PubMed ?? ''}
DOI: ${s.externalIds?.DOI ?? ''}`
    )
    .join('\n\n');

  return {
    pubmedText,
    trialsText,
    europeText,
    semanticText,
  };
}

async function synthesizeWithModel(
  inputs: ResearchInputs,
  compact = false
): Promise<RawResearchEvidence> {
  const { pubmedText, trialsText, europeText, semanticText } = buildSourceText(
    inputs,
    compact
  );

  const result = await generateObject({
    model: mistral('mistral-large-latest'),
    schema: RawResearchEvidenceSchema,
    prompt: `
You are a medical research synthesis engine.

STRICT RULES:
- Use ONLY provided sources.
- Do NOT invent citations.
- Every finding MUST include valid sourceIds.
- Prefer PubMed > EuropePMC > SemanticScholar > ClinicalTrials.
- Use SemanticScholar mainly for abstracts, metadata, and supplemental literature context.
- Do NOT make treatment recommendations.
- Use cautious, evidence-based language.
- If evidence is indirect → mark as "uncertain" or "mixed".
- If based only on trials → avoid strong conclusions.
- Do NOT assign confidence. The system computes confidence separately.

UNCERTAINTY RULES:
- If evidence is mixed or indirect, explicitly reflect uncertainty.
- Do NOT overstate benefit.
- Clearly distinguish between strong evidence and hypothesis-level evidence.
- If a conclusion cannot be supported by provided sources, say it is beyond scope instead of guessing.

PATIENT PROFILE:
${JSON.stringify(inputs.profile, null, 2)}

SCENARIO:
${inputs.scenario}

PUBMED:
${pubmedText || 'None'}

CLINICAL TRIALS:
${trialsText || 'None'}

EUROPE PMC:
${europeText || 'None'}

SEMANTIC SCHOLAR:
${semanticText || 'None'}
`,
  });

  return result.object;
}

function fallbackResearchEvidence(inputs: ResearchInputs): ResearchEvidence {
  const citations = dedupeCitations([
    ...inputs.pubmed.slice(0, 3).map((p) => ({
      sourceId: `PMID:${p.pmid}`,
      sourceType: 'PubMed' as const,
      title: p.title,
      year: p.year,
      url: p.url,
      abstract: truncate(p.abstract),
    })),
    ...inputs.semanticScholar.slice(0, 3).map((s) => ({
      sourceId: `S2:${s.paperId}`,
      sourceType: 'SemanticScholar' as const,
      title: s.title,
      year: s.year,
      url: s.url,
      abstract: truncate(s.abstract),
      authors: s.authors,
      venue: s.venue,
    })),
    ...inputs.europepmc.slice(0, 2).map((e) => ({
      sourceId: `EPMC:${e.id}`,
      sourceType: 'EuropePMC' as const,
      title: e.title,
      year: e.year,
      url: e.url,
      abstract: truncate(e.abstract),
    })),
  ]);

  const sourceIds = citations.slice(0, 4).map((c) => c.sourceId);

  const base = {
    findings:
      sourceIds.length > 0
        ? [
            {
              claim:
                'Retrieved literature provides relevant but not definitive evidence for the requested TNBC scenario.',
              relevanceToPatient:
                'The retrieved sources are related to TNBC, pembrolizumab, immunotherapy response, or neoadjuvant treatment context, but exact patient-specific applicability remains uncertain.',
              evidenceDirection: 'mixed' as const,
              strength: 'low' as const,
              sourceIds,
            },
          ]
        : [],
    cautions:
      sourceIds.length > 0
        ? [
            {
              claim:
                'Fallback synthesis was used because structured model synthesis failed, so conclusions should be interpreted with extra caution.',
              sourceIds,
            },
          ]
        : [],
    activeTrials: inputs.clinicalTrials.slice(0, 2).map((t) => ({
      nctId: t.nctId,
      title: t.title,
      status: t.status,
      phase: Array.isArray(t.phase) ? t.phase : [],
      whyRelevant:
        'Retrieved as a related clinical trial context for TNBC or the requested intervention.',
    })),
    citations,
  };

  return {
    ...base,
    confidence: {
      score: Math.min(44, computeResearchConfidence(base).score),
      level: 'low',
      reasons: [
        'Fallback evidence synthesis was used.',
        'Retrieved sources were preserved, but structured synthesis failed.',
      ],
    },
    summary:
      'Relevant sources were retrieved, but structured research synthesis failed. The available literature should be interpreted cautiously and treated as preliminary context rather than a confident conclusion.',
  };
}

function postProcessEvidence(
  rawEvidence: RawResearchEvidence,
  inputs: ResearchInputs,
  summary: string
): ResearchEvidence {
  let evidence = rawEvidence;

  evidence.findings = evidence.findings.map((f) => ({
    ...f,
    sourceIds: normalizeSourceIds(f.sourceIds),
  }));

  evidence.cautions = evidence.cautions.map((c) => ({
    ...c,
    sourceIds: normalizeSourceIds(c.sourceIds),
  }));

  const usedIds = new Set([
    ...evidence.findings.flatMap((f) => f.sourceIds),
    ...evidence.cautions.flatMap((c) => c.sourceIds),
  ]);

  const citations = dedupeCitations(
    enrichCitationsWithMetadata(evidence, inputs).filter((c) =>
      usedIds.has(c.sourceId)
    )
  );

  const base = {
    findings: evidence.findings,
    cautions: evidence.cautions,
    activeTrials: evidence.activeTrials,
    citations,
  };

  return {
    ...base,
    confidence: computeResearchConfidence(base),
    summary,
  };
}

async function buildSummary(rawEvidence: RawResearchEvidence): Promise<string> {
  const summaryResult = await generateObject({
    model: mistral('mistral-large-latest'),
    schema: z.object({
      summary: z.string(),
    }),
    prompt: `
Summarize the key takeaway for this patient scenario in 2–3 sentences.

Focus on:
- uncertainty
- realistic expectations
- evidence limitations
- whether the simulation should be interpreted as exploratory

FINDINGS:
${JSON.stringify(rawEvidence.findings, null, 2)}

CAUTIONS:
${JSON.stringify(rawEvidence.cautions, null, 2)}
`,
  });

  return summaryResult.object.summary;
}

export async function runResearchSynthesis(
  inputs: ResearchInputs
): Promise<ResearchEvidence> {
  try {
    let rawEvidence: RawResearchEvidence;

    try {
      rawEvidence = await synthesizeWithModel(inputs, false);
    } catch (firstError) {
      console.error('RESEARCH SYNTHESIS FIRST PASS FAILED:', firstError);
      rawEvidence = await synthesizeWithModel(inputs, true);
    }

    let summary =
      'Evidence was synthesized from retrieved sources and should be interpreted cautiously.';

    try {
      summary = await buildSummary(rawEvidence);
    } catch (summaryError) {
      console.error('RESEARCH SUMMARY FAILED:', summaryError);
    }

    return postProcessEvidence(rawEvidence, inputs, summary);
  } catch (err) {
    console.error('RESEARCH SYNTHESIS FAILED:', err);
    return fallbackResearchEvidence(inputs);
  }
}