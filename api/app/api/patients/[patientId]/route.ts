import { NextResponse } from 'next/server';
import { getPatient } from '@/lib/data/patient-store';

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
    patient,
  });
}