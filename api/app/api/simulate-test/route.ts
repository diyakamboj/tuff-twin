import { NextResponse } from 'next/server';
import { demoPatients } from '@/data/demo-patients';
import { searchPubMed } from '@/lib/tools/pubmed';
import { searchClinicalTrials } from '@/lib/tools/clinical-trials';
import { searchEuropePMC } from '@/lib/tools/europepmc';
import { runResearchSynthesis } from '@/lib/ai/research';
import { runGroundedTwinSimulation } from '@/lib/ai/twin';

function extractInterventionTerm(scenario: string): string {
  const s = scenario.toLowerCase();

  if (s.includes('pembrolizumab')) return 'pembrolizumab';
  if (s.includes('olaparib')) return 'olaparib';
  if (s.includes('parp')) return 'PARP inhibitor';
  if (s.includes('immunotherapy')) return 'immunotherapy';
  if (s.includes('chemotherapy')) return 'chemotherapy';

  return '';
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);

    const patientIndex = Number(searchParams.get('patient') ?? 0);
    const months = Number(searchParams.get('months') ?? 6);
    const scenario =
      searchParams.get('scenario') ??
      'Add pembrolizumab at month 3 and evaluate likely short-term response';

    const patient = demoPatients[patientIndex];

    if (!patient) {
      return NextResponse.json(
        { ok: false, error: 'Invalid patient index' },
        { status: 400 }
      );
    }

    const interventionTerm = extractInterventionTerm(scenario);

    const pubmedQuery = [
      '"triple negative breast cancer"',
      interventionTerm,
    ]
      .filter(Boolean)
      .join(' AND ');

    const europeQuery = [
      'triple negative breast cancer',
      interventionTerm,
      'treatment response',
    ]
      .filter(Boolean)
      .join(' ');

    const results = await Promise.allSettled([
      searchPubMed(pubmedQuery, 5),
      searchClinicalTrials('triple negative breast cancer', interventionTerm, 3),
      searchEuropePMC(europeQuery, 5),
    ]);

    const pubmed = results[0].status === 'fulfilled' ? results[0].value : [];
    const clinicalTrials = results[1].status === 'fulfilled' ? results[1].value : [];
    const europepmc = results[2].status === 'fulfilled' ? results[2].value : [];

    const evidence = await runResearchSynthesis({
      profile: patient,
      scenario,
      pubmed,
      clinicalTrials,
      europepmc,
    });

    const simulation = await runGroundedTwinSimulation({
      profile: patient,
      scenario,
      evidence,
      months,
    });

    return NextResponse.json({
      ok: true,
      patientId: patient.patientId,
      scenario,
      queries: {
        interventionTerm,
        pubmedQuery,
        europeQuery,
      },
      retrievalCounts: {
        pubmed: pubmed.length,
        clinicalTrials: clinicalTrials.length,
        europepmc: europepmc.length,
      },
      evidence,
      simulation,
    });
  } catch (error) {
    console.error('SIMULATE GROUNDED TEST ERROR:', error);

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}