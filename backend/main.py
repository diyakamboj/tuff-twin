import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional, Dict, Any
import uuid

from backend.agents.supervisor import get_supervisor

app = FastAPI(title="OncaTwin API")

# CORS for frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory session storage (replace with Redis in production)
sessions: Dict[str, Dict] = {}

class ChatRequest(BaseModel):
    message: str
    session_id: Optional[str] = None

class ProfileRequest(BaseModel):
    patient_id: str
    cancer_subtype: str
    stage: str
    brca1_mutation: bool = False
    brca2_mutation: bool = False
    ki67_percent: int = 50
    pd_l1_cps: int = 0
    age: int = 50
    ethnicity: str = "Unknown"

@app.post("/chat")
async def chat(request: ChatRequest):
    """Send a message to the supervisor agent."""
    # Get or create session
    session_id = request.session_id or str(uuid.uuid4())
    if session_id not in sessions:
        sessions[session_id] = {
            "patient_profile": None,
            "conversation_history": []
        }
    
    session = sessions[session_id]
    
    # Check if patient profile is loaded
    if not session["patient_profile"]:
        return {
            "session_id": session_id,
            "response": "Please load a patient profile first using /profile endpoint.",
            "simulation_data": None,
            "research_data": None,
            "requires_profile": True
        }
    
    # Process with supervisor
    supervisor = get_supervisor()
    result = await supervisor.process_message(
        user_message=request.message,
        patient_profile=session["patient_profile"],
        conversation_history=session["conversation_history"]
    )
    
    # Update conversation history
    session["conversation_history"].append({"role": "user", "content": request.message})
    session["conversation_history"].append({"role": "assistant", "content": result["response"]})
    
    # Keep only last 10 messages
    if len(session["conversation_history"]) > 10:
        session["conversation_history"] = session["conversation_history"][-10:]
    
    return {
        "session_id": session_id,
        "response": result["response"],
        "simulation_data": result["simulation_data"],
        "research_data": result["research_data"],
        "intent": result["intent"]
    }

@app.post("/profile")
async def load_profile(request: ProfileRequest, session_id: Optional[str] = None):
    """Load a patient profile into a session."""
    if not session_id:
        session_id = str(uuid.uuid4())
    
    if session_id not in sessions:
        sessions[session_id] = {
            "patient_profile": None,
            "conversation_history": []
        }
    
    sessions[session_id]["patient_profile"] = request.dict()
    
    return {
        "session_id": session_id,
        "profile_loaded": True,
        "patient": {
            "id": request.patient_id,
            "cancer_subtype": request.cancer_subtype,
            "stage": request.stage
        }
    }

@app.get("/session/{session_id}")
async def get_session(session_id: str):
    """Get session data."""
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    return {
        "has_profile": sessions[session_id]["patient_profile"] is not None,
        "history_length": len(sessions[session_id]["conversation_history"])
    }

@app.get("/health")
async def health():
    return {"status": "healthy", "supervisor": "Groq"}