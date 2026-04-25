import { NextResponse } from 'next/server';
import { z } from 'zod';
import { PatientProfileSchema } from '@/lib/schemas/patient';
import { runGroundedTwinSimulation } from '@/lib/ai/twin';
import { runResearchSynthesis } from '@/lib/ai/research';
import { searchPubMed } from '@/lib/tools/pubmed';
import { searchEuropePMC } from '@/lib/tools/europepmc';
import { searchClinicalTrials } from '@/lib/tools/clinical-trials';
import { searchSemanticScholar } from '@/lib/tools/semantic-scholar';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const INTERVENTION_LABELS: Record<string, string> = {
  pembrolizumab_chemo: 'Pembrolizumab + Chemotherapy',
  parp_inhibitor: 'PARP Inhibitor (Olaparib)',
  sacituzumab: 'Sacituzumab Govitecan',
  neoadjuvant_act: 'Neoadjuvant AC-T',
  adjuvant_cape: 'Adjuvant Capecitabine',
};

const INTERVENTION_QUERIES: Record<string, string> = {
  pembrolizumab_chemo: 'pembrolizumab neoadjuvant chemotherapy TNBC triple-negative breast cancer KEYNOTE-522 pathological complete response',
  parp_inhibitor: 'olaparib PARP inhibitor BRCA mutated triple-negative breast cancer OlympiAD progression-free survival',
  sacituzumab: 'sacituzumab govitecan Trop-2 metastatic triple-negative breast cancer ASCENT overall survival',
  neoadjuvant_act: 'neoadjuvant AC-T adriamycin cyclophosphamide paclitaxel triple-negative breast cancer pathological response',
  adjuvant_cape: 'capecitabine adjuvant residual triple-negative breast cancer CREATE-X disease-free survival',
};

const stageToTumorBurden: Record<string, number> = { I: 20, II: 45, III: 65, IV: 85 };
const stageToDfsProbability: Record<string, number> = { I: 0.92, II: 0.78, III: 0.62, IV: 0.28 };

const RequestSchema = z.object({
  patient: z.record(z.string(), z.any()),
  interventionIds: z.array(z.string()),
  months: z.number().int().min(1).max(24).default(12),
});

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = RequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: 'Invalid request' }, { status: 400, headers: CORS_HEADERS });
    }

    const { patient: rawPatient, interventionIds, months } = parsed.data;
    const ids = interventionIds.length ? interventionIds : ['pembrolizumab_chemo'];
    const labels = ids.map((id) => INTERVENTION_LABELS[id] ?? id).join(' + ');

    // Map frontend PatientProfile to backend schema
    const profile = PatientProfileSchema.parse({
      patientId: rawPatient.id ?? 'unknown',
      age: rawPatient.age ?? 45,
      ethnicity: rawPatient.ethnicity ?? 'Unknown',
      subtype: 'TNBC' as const,
      stage: rawPatient.stage ?? 'II',
      brca1Mutation: rawPatient.brca1Mutation ?? false,
      brca2Mutation: rawPatient.brca2Mutation ?? false,
      pdl1Cps: rawPatient.pdl1Cps,
      ki67Percent: rawPatient.ki67Percent ?? 60,
      ca153Baseline: rawPatient.ca153Baseline ?? 30,
      tumorSizeCm: rawPatient.tumorSizeCm ?? 2.5,
      lymphNodePositive: rawPatient.lymphNodePositive ?? false,
      priorTreatments: rawPatient.priorTreatments ?? [],
      medications: rawPatient.medications ?? [],
      comorbidities: rawPatient.comorbidities ?? [],
      lifestyleFactors: rawPatient.lifestyleFactors ?? [],
    });

    // Build search queries for evidence retrieval
    const query = ids.map((id) => INTERVENTION_QUERIES[id]).filter(Boolean).join(' OR ');
    const baselineQuery = `triple negative breast cancer stage ${profile.stage} treatment outcomes`;

    const [pubmedResults, europeResults, trialsResults, semanticResults] = await Promise.allSettled([
      searchPubMed(query || baselineQuery, 5),
      searchEuropePMC(query || baselineQuery, 3),
      searchClinicalTrials('triple-negative breast cancer', labels, 2),
      searchSemanticScholar(query || baselineQuery, 3),
    ]);

    const pubmed = pubmedResults.status === 'fulfilled' ? pubmedResults.value : [];
    const europepmc = europeResults.status === 'fulfilled' ? europeResults.value : [];
    const trials = trialsResults.status === 'fulfilled' ? trialsResults.value : [];
    const semanticScholar = semanticResults.status === 'fulfilled' ? semanticResults.value : [];

    const scenario = `${labels} for Stage ${profile.stage} TNBC patient (${profile.ethnicity}, ${profile.age}y)`;

    // Synthesize evidence first, then run grounded simulation
    let evidence: Awaited<ReturnType<typeof runResearchSynthesis>>;
    try {
      evidence = await runResearchSynthesis({ profile, scenario, pubmed, clinicalTrials: trials, europepmc, semanticScholar });
    } catch {
      evidence = { findings: [], cautions: [], activeTrials: [], citations: [], confidence: { score: 35, level: 'low', reasons: ['Evidence synthesis unavailable.'] }, summary: 'Evidence synthesis failed — simulation is exploratory only.' };
    }

    const interventionSimResult = await runGroundedTwinSimulation({ profile, scenario, evidence, months });

    // Build baseline progression from stage-based clinical priors
    const startCA153 = profile.ca153Baseline;
    const startTumorBurden = stageToTumorBurden[profile.stage] ?? 45;
    const startDFS = stageToDfsProbability[profile.stage] ?? 0.78;

    const baselineProgression = Array.from({ length: months + 1 }, (_, m) => {
      const t = m / Math.max(months, 1);
      const decay = 1 - Math.pow(1 - t, 2);
      return {
        month: m,
        ca153: +Math.max(5, startCA153 * (1 - 0.06 * decay)).toFixed(1),
        tumorBurdenScore: +Math.max(5, startTumorBurden * (1 - 0.08 * decay)).toFixed(1),
        dfsProbability: +Math.min(100, startDFS * 100 * (1 + 0.04 * decay)).toFixed(1),
        treatmentResponse: 'stable' as const,
      };
    });

    // Convert intervention progression (months 1..N) and prepend month 0 baseline
    const interventionProgression = [
      {
        month: 0,
        ca153: startCA153,
        tumorBurdenScore: startTumorBurden,
        dfsProbability: +(startDFS * 100).toFixed(1),
        treatmentResponse: 'stable' as const,
      },
      ...interventionSimResult.progression.map((p) => ({
        month: p.month,
        ca153: p.ca153,
        tumorBurdenScore: p.tumorBurdenScore,
        dfsProbability: +(p.dfsProbability * 100).toFixed(1),
        treatmentResponse: p.treatmentResponse,
        note: p.note,
      })),
    ];

    // Map citations to frontend ResearchPaper format
    const papers = evidence.citations.slice(0, 6).map((c, i) => ({
      id: c.sourceId,
      title: c.title,
      authors: (c.authors ?? []).slice(0, 3).join(', ') || 'et al.',
      journal: c.venue ?? c.sourceType,
      year: parseInt(c.year ?? '2020') || 2020,
      citations: 0,
      relevance: Math.max(0.5, 0.9 - i * 0.08),
      summary: (c.abstract ?? '').slice(0, 250) || 'See full text.',
      finding: (c.abstract ?? '').slice(0, 120) || 'See abstract.',
      tag: 'Supporting' as const,
      url: c.url ?? '',
    }));

    const trialList = evidence.activeTrials.slice(0, 3).map((t) => ({
      nctId: t.nctId,
      title: t.title,
      status: t.status,
      phase: t.phase,
    }));

    return NextResponse.json(
      {
        ok: true,
        simulation: {
          baseline: baselineProgression,
          intervention: interventionProgression,
          months,
          interventionIds: ids,
          interventionLabels: ids.map((id) => INTERVENTION_LABELS[id] ?? id),
          rationale: interventionSimResult.rationale,
          confidence: interventionSimResult.confidence,
        },
        research: {
          papers,
          trials: trialList,
          sources: { pubmed: pubmed.length, europepmc: europepmc.length, trials: trials.length },
          summary: evidence.summary,
        },
      },
      { headers: CORS_HEADERS }
    );
  } catch (error) {
    console.error('SIMULATE ROUTE ERROR:', error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Simulation failed' },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
