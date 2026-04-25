import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getPatient, addPatientExperiment } from '@/lib/data/patient-store';
import { searchPubMed } from '@/lib/tools/pubmed';
import { searchClinicalTrials } from '@/lib/tools/clinical-trials';
import { searchEuropePMC } from '@/lib/tools/europepmc';
import { searchSemanticScholar } from '@/lib/tools/semantic-scholar';
import { runResearchSynthesis } from '@/lib/ai/research';
import { runGroundedTwinSimulation } from '@/lib/ai/twin';

const RunExperimentSchema = z.object({
  scenario: z.string().min(1),
  months: z.number().int().min(1).max(24).default(6),
});

function extractInterventionTerm(scenario: string): string {
  const s = scenario.toLowerCase();

  if (s.includes('pembrolizumab')) return 'pembrolizumab';
  if (s.includes('olaparib')) return 'olaparib';
  if (s.includes('parp')) return 'PARP inhibitor';
  if (s.includes('immunotherapy')) return 'immunotherapy';
  if (s.includes('chemotherapy')) return 'chemotherapy';

  return '';
}

export async function POST(
  req: Request,
  context: { params: Promise<{ patientId: string }> }
) {
  try {
    const { patientId } = await context.params;
    const body = RunExperimentSchema.parse(await req.json());

    const patient = getPatient(patientId);

    if (!patient) {
      return NextResponse.json(
        { ok: false, error: 'Patient not found' },
        { status: 404 }
      );
    }

    const interventionTerm = extractInterventionTerm(body.scenario);

    const pubmedQuery = ['"triple negative breast cancer"', interventionTerm]
      .filter(Boolean)
      .join(' AND ');

    const europeQuery = [
      'triple negative breast cancer',
      interventionTerm,
      'treatment response',
    ]
      .filter(Boolean)
      .join(' ');

    const semanticScholarQuery = [
      'triple negative breast cancer',
      interventionTerm,
      'pembrolizumab',
      'neoadjuvant chemotherapy',
      'pathological complete response',
    ]
      .filter(Boolean)
      .join(' ');

    const results = await Promise.allSettled([
      searchPubMed(pubmedQuery, 5),
      searchClinicalTrials('triple negative breast cancer', interventionTerm, 3),
      searchEuropePMC(europeQuery, 5),
      searchSemanticScholar(semanticScholarQuery, 5),
    ]);

    const pubmed = results[0].status === 'fulfilled' ? results[0].value : [];
    const clinicalTrials =
      results[1].status === 'fulfilled' ? results[1].value : [];
    const europepmc =
      results[2].status === 'fulfilled' ? results[2].value : [];
    const semanticScholar =
      results[3].status === 'fulfilled' ? results[3].value : [];

    const evidence = await runResearchSynthesis({
      profile: patient.profile,
      scenario: body.scenario,
      pubmed,
      clinicalTrials,
      europepmc,
      semanticScholar,
    });

    const simulation = await runGroundedTwinSimulation({
      profile: patient.profile,
      scenario: body.scenario,
      evidence,
      months: body.months,
    });

    const message =
      'Experiment completed. The simulation is grounded in retrieved research evidence and should be interpreted as exploratory, not clinical advice.';

    const savedExperiment = addPatientExperiment(patientId, {
      patientId,
      scenario: body.scenario,
      evidence,
      simulation,
      message,
    });

    return NextResponse.json({
      ok: true,
      patientId,
      scenario: body.scenario,
      months: body.months,
      updateGraph: true,
      updateEvidencePanel: true,
      retrievalCounts: {
        pubmed: pubmed.length,
        clinicalTrials: clinicalTrials.length,
        europepmc: europepmc.length,
        semanticScholar: semanticScholar.length,
      },
      experiment: savedExperiment,
      evidence,
      simulation,
      message,
    });
  } catch (error) {
    console.error('RUN EXPERIMENT ERROR:', error);

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : 'Failed to run experiment',
      },
      { status: 500 }
    );
  }
}