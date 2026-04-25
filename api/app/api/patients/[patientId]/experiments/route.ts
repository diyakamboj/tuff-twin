import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  addPatientExperiment,
  getPatient,
  getPatientExperiments,
} from '@/lib/data/patient-store';
import { ResearchEvidenceSchema } from '@/lib/schemas/research-evidence';
import { SimulationOutputSchema } from '@/lib/schemas/simulation';

const CreateExperimentSchema = z.object({
  scenario: z.string().min(1),
  message: z.string().default(''),
  evidence: ResearchEvidenceSchema.nullable().default(null),
  simulation: SimulationOutputSchema.nullable().default(null),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ patientId: string }> }
) {
  const { patientId } = await context.params;

  const patient = getPatient(patientId);

  if (!patient) {
    return NextResponse.json(
      { ok: false, error: 'Patient not found' },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    patientId,
    experiments: getPatientExperiments(patientId),
  });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ patientId: string }> }
) {
  try {
    const { patientId } = await context.params;

    const patient = getPatient(patientId);

    if (!patient) {
      return NextResponse.json(
        { ok: false, error: 'Patient not found' },
        { status: 404 }
      );
    }

    const body = CreateExperimentSchema.parse(await req.json());

    const experiment = addPatientExperiment(patientId, {
      patientId,
      scenario: body.scenario,
      message: body.message,
      evidence: body.evidence,
      simulation: body.simulation,
    });

    return NextResponse.json({
      ok: true,
      experiment,
    });
  } catch (error) {
    console.error('CREATE EXPERIMENT ERROR:', error);

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Invalid experiment payload',
      },
      { status: 400 }
    );
  }
}