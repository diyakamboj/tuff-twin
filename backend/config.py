import os


class Settings:
    APP_NAME = "CardioTwin"
    ENVIRONMENT = os.getenv("ENVIRONMENT", "development")
    PUBMED_API_KEY = os.getenv("PUBMED_API_KEY")
    CLINICAL_TRIALS_API_KEY = os.getenv("CLINICAL_TRIALS_API_KEY")
    OPENALEX_API_KEY = os.getenv("OPENALEX_API_KEY")


settings = Settings()
