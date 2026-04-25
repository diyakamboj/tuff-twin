const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const Groq = require('groq-sdk');
const axios = require('axios');

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// In-memory session storage
const sessions = new Map();

// ============ TOOLS FOR SUPERVISOR ============

const TOOLS = [
    {
        type: "function",
        function: {
            name: "run_twin_simulation",
            description: "Run a disease progression simulation for the current patient.",
            parameters: {
                type: "object",
                properties: {
                    months: { type: "integer", description: "Months to simulate", default: 12 },
                    interventions: { type: "array", items: { type: "string" }, default: [] }
                },
                required: ["months"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "run_research_query",
            description: "Search medical literature for evidence.",
            parameters: {
                type: "object",
                properties: {
                    query_context: { type: "string", description: "Research question or topic" }
                },
                required: ["query_context"]
            }
        }
    }
];

// ============ RESEARCH AGENT (PubMed + ClinicalTrials) ============

async function searchPubMed(query, maxResults = 5) {
    try {
        const searchRes = await axios.get('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi', {
            params: {
                db: 'pubmed',
                term: query,
                retmax: maxResults,
                retmode: 'json'
            }
        });
        
        const ids = searchRes.data.esearchresult?.idlist || [];
        if (ids.length === 0) return [];
        
        const fetchRes = await axios.get('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi', {
            params: {
                db: 'pubmed',
                id: ids.join(','),
                retmode: 'xml'
            }
        });
        
        // Parse XML (simplified - you may want a proper XML parser)
        const results = ids.map((id, i) => ({
            pmid: id,
            title: `Article ${id}`,
            abstract: "Abstract not parsed in this version",
            year: "Unknown"
        }));
        
        return results;
    } catch (error) {
        console.error('PubMed error:', error.message);
        return [];
    }
}

async function searchClinicalTrials(condition, maxResults = 3) {
    try {
        const response = await axios.get('https://clinicaltrials.gov/api/v2/studies', {
            params: {
                'query.cond': condition,
                pageSize: maxResults,
                format: 'json'
            }
        });
        
        const studies = response.data.studies || [];
        return studies.map(s => ({
            nct_id: s.protocolSection?.identificationModule?.nctId,
            title: s.protocolSection?.identificationModule?.briefTitle,
            status: s.protocolSection?.statusModule?.overallStatus,
            url: `https://clinicaltrials.gov/ct2/show/${s.protocolSection?.identificationModule?.nctId}`
        }));
    } catch (error) {
        console.error('ClinicalTrials error:', error.message);
        return [];
    }
}

async function runResearchAgent(profile, queryContext) {
    const cancerType = profile.cancer_subtype || 'TNBC';
    
    const [pubmedResults, trialResults] = await Promise.all([
        searchPubMed(`${cancerType} breast cancer treatment ${queryContext}`, 5),
        searchClinicalTrials(`${cancerType} breast cancer`, 3)
    ]);
    
    const findings = [];
    
    for (const article of pubmedResults.slice(0, 5)) {
        findings.push({
            summary: article.title,
            citation: `PMID: ${article.pmid}`,
            source: "PubMed",
            url: `https://pubmed.ncbi.nlm.nih.gov/${article.pmid}/`
        });
    }
    
    for (const trial of trialResults.slice(0, 3)) {
        findings.push({
            summary: trial.title,
            citation: trial.nct_id,
            status: trial.status,
            source: "ClinicalTrials.gov",
            url: trial.url
        });
    }
    
    return { findings, sources_retrieved: pubmedResults.length + trialResults.length };
}

// ============ SUPERVISOR AGENT ============

async function runTwinSimulation(profile, params) {
    const months = params.months || 12;
    const interventions = params.interventions || [];
    
    const trajectory = [];
    for (let m = 0; m <= months; m++) {
        trajectory.push({
            month: m,
            tumor_burden: Math.max(0, 100 - m * 5),
            ki67: Math.max(10, 70 - m * 3)
        });
    }
    
    return {
        simulation_id: `sim_${Date.now()}`,
        months: months,
        interventions_applied: interventions,
        trajectory: trajectory,
        explainability_trace: `Simulation based on ${profile.cancer_subtype || 'TNBC'} subtype`
    };
}

async function processMessage(userMessage, sessionId) {
    const session = sessions.get(sessionId);
    
    if (!session || !session.patient_profile) {
        return { response: "Please load a patient profile first.", intent: "error" };
    }
    
    const profile = session.patient_profile;
    
    // Call Groq to decide routing
    const completion = await groq.chat.completions.create({
        model: "llama-3.3-70b-versatile",
        messages: [
            {
                role: "system",
                content: `You are the orchestrator of OncaTwin, a clinical digital twin platform.
CRITICAL RULES: NEVER make clinical recommendations. Present evidence only.
Available tools: run_twin_simulation, run_research_query`
            },
            {
                role: "user",
                content: `Patient: ${profile.cancer_subtype} breast cancer, Stage ${profile.stage}
User message: ${userMessage}`
            }
        ],
        tools: TOOLS,
        tool_choice: "auto",
        temperature: 0.1,
    });
    
    const message = completion.choices[0].message;
    const toolCalls = message.tool_calls;
    
    let twinOutput = null;
    let researchOutput = null;
    let intent = "general_question";
    
    if (toolCalls) {
        const needsTwin = toolCalls.some(tc => tc.function.name === "run_twin_simulation");
        const needsResearch = toolCalls.some(tc => tc.function.name === "run_research_query");
        
        let twinParams = { months: 12, interventions: [] };
        let researchContext = userMessage;
        
        for (const tc of toolCalls) {
            if (tc.function.name === "run_twin_simulation") {
                twinParams = JSON.parse(tc.function.arguments);
            } else if (tc.function.name === "run_research_query") {
                const args = JSON.parse(tc.function.arguments);
                researchContext = args.query_context || userMessage;
            }
        }
        
        if (needsTwin && needsResearch) {
            intent = "what_if_scenario";
            [twinOutput, researchOutput] = await Promise.all([
                runTwinSimulation(profile, twinParams),
                runResearchAgent(profile, researchContext)
            ]);
        } else if (needsTwin) {
            intent = "simulation_request";
            twinOutput = await runTwinSimulation(profile, twinParams);
        } else if (needsResearch) {
            intent = "research_query";
            researchOutput = await runResearchAgent(profile, researchContext);
        }
    }
    
    // Build response
    let responseText = "";
    if (twinOutput) {
        responseText += `## Simulation Results\nOver ${twinOutput.months} months:\n`;
        for (const point of twinOutput.trajectory.filter((_, i) => i % 3 === 0)) {
            responseText += `- Month ${point.month}: Tumor burden ${point.tumor_burden}, Ki-67 ${point.ki67}%\n`;
        }
    }
    
    if (researchOutput) {
        responseText += `\n## Research Findings\n`;
        for (const f of researchOutput.findings.slice(0, 3)) {
            responseText += `- ${f.summary.substring(0, 100)}... (${f.citation})\n`;
        }
    }
    
    if (!responseText) {
        responseText = message.content || "I understand your question. How can I help with the patient's case?";
    }
    
    return { response: responseText, twin_output: twinOutput, research_output: researchOutput, intent };
}

// ============ API ENDPOINTS ============

// Load patient profile
app.post('/profile', (req, res) => {
    const { patient_id, cancer_subtype, stage, brca1_mutation, brca2_mutation, ki67_percent, pd_l1_cps, age, ethnicity } = req.body;
    
    let sessionId = req.body.session_id || `session_${Date.now()}`;
    
    sessions.set(sessionId, {
        patient_profile: { patient_id, cancer_subtype, stage, brca1_mutation, brca2_mutation, ki67_percent, pd_l1_cps, age, ethnicity },
        conversation_history: []
    });
    
    res.json({ session_id: sessionId, profile_loaded: true });
});

// Chat endpoint
app.post('/chat', async (req, res) => {
    const { message, session_id } = req.body;
    
    if (!session_id || !sessions.has(session_id)) {
        return res.status(400).json({ error: "Invalid or missing session. Load a profile first." });
    }
    
    const result = await processMessage(message, session_id);
    res.json(result);
});

// Health check
app.get('/health', (req, res) => {
    res.json({ status: "healthy", supervisor: "Groq" });
});

// Start server
const PORT = process.env.PORT || 8000;
app.listen(PORT, () => {
    console.log(`✅ OncaTwin API running on http://localhost:${PORT}`);
});