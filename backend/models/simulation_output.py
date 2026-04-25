from pydantic import BaseModel
from typing import Any, Dict, List


class TimeStep(BaseModel):
    month: int
    ca_15_3: float
    tumor_burden_score: float
    dfs_probability: float
    treatment_response: str
    notes: str


class SimulationOutput(BaseModel):
    patient_id: str
    simulation_months: int
    interventions_applied: List[str]
    baseline: Dict[str, Any]
    progression: List[TimeStep]
    confidence_range: Dict[str, List[float]]
    explainability_trace: str
    risk_flags: List[str]
