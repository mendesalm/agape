"""Baseline inicial das tabelas agape_* do E-Sigma Taverna.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-11-30
"""
from typing import Sequence, Union
from alembic import op  # noqa: F401
import sqlalchemy as sa  # noqa: F401

revision: str = "0001_baseline"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Em bases já existentes, execute: alembic stamp 0001_baseline
    pass


def downgrade() -> None:
    pass
