const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const Groq = require('groq-sdk');
const axios = require('axios');

dotenv.config({ path: '.env.local' });

const app = express();
app.use(cors());
app.use(express.json());

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

const NEXT_BACKEND_URL = process.env.NEXT_BACKEND_URL || 'http://localhost:3000';

// In-memory supervisor sessions.
// Real experiment history is stored by your Next.js backend.
const sessions = new Map();

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'run_patient_experiment',
      description:
        'Run a research-grounded simulation experiment for the selected patient. Use this for what-if treatment scenarios, intervention scenarios, simulation requests, or questions that should update the graph.',
      parameters: {
        type: 'object',
        properties: {
          scenario: {
            type: 'string',
            description:
              'The patient-specific what-if scenario or intervention the user wants to test.',
          },
          months: {
            type: 'integer',
            description: 'Number of months to simulate.',
            default: 6,
          },
        },
        required: ['scenario'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'answer_general_question',
      description:
        'Use this when the user is asking a general question that does not require running a new simulation or changing the graph.',
      parameters: {
        type: 'object',
        properties: {
          answer: {
            type: 'string',
            description:
              'A cautious, non-clinical answer to the user question.',
          },
        },
        required: ['answer'],
      },
    },
  },
];

function normalizePatientId(value) {
  if (!value) return 'P001';
  return String(value).trim();
}

function extractPatientIdFromProfile(profile) {
  return normalizePatientId(
    profile.patientId ||
      profile.patient_id ||
      profile.id ||
      profile.patient ||
      'P001'
  );
}

function formatExperimentResponse(apiData) {
  const evidence = apiData.evidence;
  const simulation = apiData.simulation;

  const researchConfidence = evidence?.confidence
    ? `${evidence.confidence.level} (${evidence.confidence.score}/100)`
    : 'not available';

  const simulationConfidence = simulation?.confidence
    ? `${simulation.confidence.level} (${simulation.confidence.score}/100)`
    : 'not available';

  const findings = evidence?.findings ?? [];
  const progression = simulation?.progression ?? [];

  const finalPoint = progression[progression.length - 1];

  let response = `## Research-grounded simulation completed\n\n`;
  response += `**Scenario:** ${apiData.scenario}\n\n`;
  response += `**Research confidence:** ${researchConfidence}\n`;
  response += `**Simulation confidence:** ${simulationConfidence}\n\n`;

  if (evidence?.summary) {
    response += `### Evidence synthesis\n${evidence.summary}\n\n`;
  }

  if (finalPoint) {
    response += `### Simulation summary\n`;
    response += `By month ${finalPoint.month}, the model estimates:\n`;
    response += `- CA15-3: ${finalPoint.ca153}\n`;
    response += `- Tumor burden score: ${finalPoint.tumorBurdenScore}\n`;
    response += `- DFS probability: ${finalPoint.dfsProbability}\n`;
    response += `- Treatment response: ${finalPoint.treatmentResponse}\n\n`;
  }

  if (findings.length > 0) {
    response += `### Key findings\n`;
    for (const finding of findings.slice(0, 3)) {
      response += `- ${finding.claim}\n`;
    }
    response += `\n`;
  }

  response += `This is exploratory research support, not clinical advice.`;

  return response;
}

async function runPatientExperiment(patientId, scenario, months) {
  const url = `${NEXT_BACKEND_URL}/api/patients/${encodeURIComponent(
    patientId
  )}/experiments/run`;

  const res = await axios.post(url, {
    scenario,
    months,
  });

  return res.data;
}

async function processMessage(userMessage, sessionId) {
  const session = sessions.get(sessionId);

  if (!session || !session.patientProfile) {
    return {
      ok: false,
      intent: 'error',
      response: 'Please load a patient profile first.',
      updateGraph: false,
      updateEvidencePanel: false,
      evidence: null,
      simulation: null,
      experiment: null,
    };
  }

  const patientId = session.patientId;
  const profile = session.patientProfile;

  const completion = await groq.chat.completions.create({
    model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    messages: [
      {
        role: 'system',
        content: `
You are the supervisor agent for OncaTwin, a research-grounded oncology digital twin platform.

Your job:
- Decide whether the user request requires a new patient experiment/simulation.
- If the user asks a "what if", treatment scenario, intervention, drug timing, graph change, outcome projection, disease progression, or simulation, call run_patient_experiment.
- If the user asks a general explanation question that does not need a graph update, call answer_general_question.

CRITICAL SAFETY RULES:
- Never give clinical recommendations.
- Never tell a clinician what treatment they should choose.
- Present evidence and simulation outputs as exploratory.
- Say when something is outside the available evidence.
- Do not invent sources or clinical facts.
- Use cautious language.

Current patient:
${JSON.stringify(profile, null, 2)}
`,
      },
      {
        role: 'user',
        content: userMessage,
      },
    ],
    tools: TOOLS,
    tool_choice: 'auto',
    temperature: 0.1,
  });

  const message = completion.choices[0]?.message;
  const toolCalls = message?.tool_calls ?? [];

  let intent = 'general_question';

  if (toolCalls.length > 0) {
    const experimentCall = toolCalls.find(
      (tc) => tc.function.name === 'run_patient_experiment'
    );

    const generalCall = toolCalls.find(
      (tc) => tc.function.name === 'answer_general_question'
    );

    if (experimentCall) {
      intent = 'what_if_scenario';

      let args = {};
      try {
        args = JSON.parse(experimentCall.function.arguments || '{}');
      } catch {
        args = {};
      }

      const scenario = args.scenario || userMessage;
      const months =
        Number.isInteger(args.months) && args.months > 0 ? args.months : 6;

      const apiData = await runPatientExperiment(patientId, scenario, months);

      const response = formatExperimentResponse(apiData);

      return {
        ok: true,
        intent,
        response,
        patientId,
        scenario,
        months,
        updateGraph: true,
        updateEvidencePanel: true,
        retrievalCounts: apiData.retrievalCounts,
        evidence: apiData.evidence,
        simulation: apiData.simulation,
        experiment: apiData.experiment,
        message: apiData.message,
      };
    }

    if (generalCall) {
      intent = 'general_question';

      let args = {};
      try {
        args = JSON.parse(generalCall.function.arguments || '{}');
      } catch {
        args = {};
      }

      return {
        ok: true,
        intent,
        response:
          args.answer ||
          message?.content ||
          'I can answer general questions or run a patient-specific experiment.',
        patientId,
        updateGraph: false,
        updateEvidencePanel: false,
        evidence: null,
        simulation: null,
        experiment: null,
      };
    }
  }

  return {
    ok: true,
    intent,
    response:
      message?.content ||
      'I can help explain the patient profile or run a research-grounded simulation scenario.',
    patientId,
    updateGraph: false,
    updateEvidencePanel: false,
    evidence: null,
    simulation: null,
    experiment: null,
  };
}

app.post('/profile', (req, res) => {
  const profile = req.body.profile || req.body;
  const patientId = extractPatientIdFromProfile(profile);
  const sessionId = req.body.sessionId || req.body.session_id || `session_${Date.now()}`;

  sessions.set(sessionId, {
    patientId,
    patientProfile: {
      ...profile,
      patientId,
    },
    conversationHistory: [],
  });

  res.json({
    ok: true,
    sessionId,
    patientId,
    profileLoaded: true,
  });
});

app.post('/chat', async (req, res) => {
  try {
    const { message, sessionId, session_id } = req.body;
    const resolvedSessionId = sessionId || session_id;

    if (!message) {
      return res.status(400).json({
        ok: false,
        error: 'Missing message.',
      });
    }

    if (!resolvedSessionId || !sessions.has(resolvedSessionId)) {
      return res.status(400).json({
        ok: false,
        error: 'Invalid or missing session. Load a profile first.',
      });
    }

    const result = await processMessage(message, resolvedSessionId);

    const session = sessions.get(resolvedSessionId);
    session.conversationHistory.push({
      role: 'user',
      content: message,
      createdAt: new Date().toISOString(),
    });
    session.conversationHistory.push({
      role: 'assistant',
      content: result.response,
      createdAt: new Date().toISOString(),
    });

    res.json(result);
  } catch (error) {
    console.error('SUPERVISOR CHAT ERROR:', error);

    res.status(500).json({
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : 'Supervisor failed to process message.',
    });
  }
});

app.get('/sessions/:sessionId', (req, res) => {
  const session = sessions.get(req.params.sessionId);

  if (!session) {
    return res.status(404).json({
      ok: false,
      error: 'Session not found.',
    });
  }

  res.json({
    ok: true,
    session,
  });
});

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    status: 'healthy',
    supervisor: 'Groq',
    backend: NEXT_BACKEND_URL,
  });
});

const PORT = process.env.SUPERVISOR_PORT || 8000;

app.listen(PORT, () => {
  console.log(`OncaTwin supervisor running on http://localhost:${PORT}`);
  console.log(`🔗 Connected to Next backend at ${NEXT_BACKEND_URL}`);
});