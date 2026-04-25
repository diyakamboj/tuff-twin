import { generateObject } from 'ai';
import { mistral } from '@ai-sdk/mistral';
import type { PatientProfile } from '@/lib/schemas/patient';
import type { ResearchEvidence } from '@/lib/schemas/research-evidence';
import {
  RawSimulationOutputSchema,
  type SimulationOutput,
} from '@/lib/schemas/simulation';

function confidenceLevel(score: number): 'low' | 'moderate' | 'high' {
  if (score >= 70) return 'high';
  if (score >= 45) return 'moderate';
  return 'low';
}

function computeSimulationConfidence(
  evidence: ResearchEvidence,
  rationaleCount: number,
  citationCount: number
) {
  let score = evidence.confidence.score * 0.85;

  const reasons = [
    `Derived from research confidence (${evidence.confidence.score}).`,
  ];

  if (rationaleCount >= 3) {
    score += 4;
    reasons.push('Multiple rationale statements support simulation.');
  } else {
    score -= 4;
    reasons.push('Limited rationale support.');
  }

  if (citationCount >= 2) {
    score += 3;
    reasons.push('Citations support simulation.');
  } else {
    score -= 6;
    reasons.push('Weak citation support.');
  }

  const uncertainRatio =
    evidence.findings.filter(
      (f) => f.evidenceDirection === 'uncertain' || f.strength === 'low'
    ).length / (evidence.findings.length || 1);

  if (uncertainRatio > 0.5) {
    score -= 12;
    reasons.push('Significant uncertainty in evidence.');
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  return {
    score,
    level: confidenceLevel(score),
    reasons,
  };
}

function buildExplainabilityTrace(
  profile: PatientProfile,
  evidence: ResearchEvidence,
  scenario: string
): string[] {
  const trace: string[] = [];

  trace.push(`Scenario evaluated: ${scenario}`);
  trace.push(`Stage ${profile.stage} TNBC sets the baseline disease-risk context.`);

  if (profile.pdl1Cps !== undefined) {
    trace.push(
      `PD-L1 CPS of ${profile.pdl1Cps} makes immunotherapy evidence relevant, but it does not guarantee individual response.`
    );
  }

  if (profile.ki67Percent !== undefined) {
    trace.push(
      `Ki-67 of ${profile.ki67Percent}% suggests highly proliferative tumor biology.`
    );
  }

  if (profile.tumorSizeCm !== undefined) {
    trace.push(
      `Tumor size of ${profile.tumorSizeCm} cm contributes to baseline tumor-burden context.`
    );
  }

  if (profile.lymphNodePositive) {
    trace.push(
      'Positive lymph node status increases baseline concern for higher-risk disease behavior.'
    );
  }

  if (profile.brca1Mutation) {
    trace.push(
      'BRCA1 mutation is included as a relevant biological factor, but current evidence may not fully define its interaction with pembrolizumab response.'
    );
  }

  const uncertainCount = evidence.findings.filter(
    (f) => f.evidenceDirection === 'uncertain' || f.strength === 'low'
  ).length;

  if (uncertainCount > 0) {
    trace.push(
      'Several evidence findings are uncertain or low strength, so the simulation remains conservative.'
    );
  }

  trace.push(
    `Research confidence is ${evidence.confidence.level} (${evidence.confidence.score}/100), so the simulated trajectory should be interpreted as exploratory.`
  );

  return trace;
}

function buildRiskFlags(profile: PatientProfile): string[] {
  const flags: string[] = [];

  flags.push(`Stage ${profile.stage} TNBC`);

  if (profile.brca1Mutation) {
    flags.push('BRCA1 mutation present');
  }

  if (profile.brca2Mutation) {
    flags.push('BRCA2 mutation present');
  }

  if (profile.lymphNodePositive) {
    flags.push('Lymph node involvement present');
  }

  if (profile.ki67Percent >= 60) {
    flags.push('High Ki-67 / high proliferative index');
  }

  if (profile.tumorSizeCm >= 5) {
    flags.push('Large baseline tumor size');
  }

  if (profile.ca153Baseline >= 35) {
    flags.push('Elevated or borderline CA15-3 baseline');
  }

  return flags;
}

function makeNote(current: any, prev?: any): string {
  if (!prev) return 'Baseline disease state prior to intervention.';

  if (current.treatmentResponse === 'responding') {
    return 'Gradual improvement observed following intervention, consistent with evidence.';
  }

  if (current.treatmentResponse === 'progressing') {
    return 'Disease progression observed despite intervention.';
  }

  return 'Disease remains relatively stable with minor variation.';
}

function cleanRationaleStatement(statement: string, months: number): string {
  return statement.replace(/month\s+(\d+)/gi, (match, value) => {
    const mentionedMonth = Number(value);

    if (mentionedMonth > months) {
      return `the requested ${months}-month simulation period`;
    }

    return match;
  });
}

export async function runGroundedTwinSimulation({
  profile,
  scenario,
  evidence,
  months = 6,
}: {
  profile: PatientProfile;
  scenario: string;
  evidence: ResearchEvidence;
  months?: number;
}): Promise<SimulationOutput> {
  const result = await generateObject({
    model: mistral('mistral-large-latest'),
    schema: RawSimulationOutputSchema,
    prompt: `
You are a research-grounded TNBC digital twin simulation engine.

STRICT RULES:
- Base simulation ONLY on provided evidence.
- Do NOT invent medical claims.
- Do NOT assume guaranteed benefit.
- Reflect uncertainty explicitly.
- Do NOT assign confidence.
- Do NOT mention months outside the requested simulation duration of ${months} months.

REALISM RULES:
- No perfect improvement curves.
- Improvements must be gradual.
- Delayed treatment effect if intervention occurs later.
- Maintain baseline risk for stage III disease.
- If evidence is mixed → show partial or delayed response.

UNCERTAINTY RULES:
- If evidence is uncertain → reflect that in trajectory.
- Do NOT create overly optimistic outcomes.
- If evidence is indirect → keep results conservative.

PATIENT PROFILE:
${JSON.stringify(profile, null, 2)}

SCENARIO:
${scenario}

SIMULATION MONTHS:
${months}

EVIDENCE FINDINGS:
${JSON.stringify(evidence.findings, null, 2)}
`,
  });

  const raw = result.object;

  const progression = raw.progression
    .slice(0, months)
    .map((p, i, arr) => ({
      month: i + 1,
      ca153: Number(p.ca153.toFixed(1)),
      tumorBurdenScore: Number(p.tumorBurdenScore.toFixed(1)),
      dfsProbability: Number(p.dfsProbability.toFixed(2)),
      treatmentResponse: p.treatmentResponse,
      note: makeNote(p, i > 0 ? arr[i - 1] : undefined),
    }));

  const fallbackSources = evidence.citations.map((c) => c.sourceId);

  const rationale = raw.rationale.map((r) => ({
    ...r,
    statement: cleanRationaleStatement(r.statement, months),
    sourceIds: r.sourceIds.length
      ? r.sourceIds
      : fallbackSources.slice(0, 2),
  }));

  return {
    patientId: profile.patientId,
    simulationMonths: months,
    interventionsApplied: raw.interventionsApplied,
    progression,
    rationale,
    explainabilityTrace: buildExplainabilityTrace(profile, evidence, scenario),
    riskFlags: buildRiskFlags(profile),
    citations: evidence.citations,
    confidence: computeSimulationConfidence(
      evidence,
      rationale.length,
      evidence.citations.length
    ),
  };
}