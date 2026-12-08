from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Application settings loaded from environment variables or defaults."""

    app_name: str = "RAILCORE INDIA API"
    app_version: str = "0.1.0"
    api_v1_prefix: str = "/api/v1"
    sqlite_db_path: str = str(BACKEND_ROOT / "railcore.db")
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    model_config = SettingsConfigDict(
        env_prefix="RAILCORE_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
