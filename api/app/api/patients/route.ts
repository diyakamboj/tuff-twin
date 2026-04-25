import { NextResponse } from 'next/server';
import { getAllPatients } from '@/lib/data/patient-store';

export async function GET() {
  const patients = getAllPatients();

  return NextResponse.json({
    ok: true,
    patients: patients.map((patient) => ({
      patientId: patient.patientId,
      profile: patient.profile,
      experimentCount: patient.experiments.length,
    })),
  });
}