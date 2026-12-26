"""Rules for the screens that can be checked in their source."""
from pathlib import Path

SRC = Path(__file__).parent.parent / "frontend" / "src"


def test_pop_ups_go_through_one_helper():
    """Every pop-up uses lib/notify.ts, so they all look and behave the same."""
    direct = [p.name for p in SRC.rglob("*.ts*")
              if p.name != "notify.ts" and ("toast(" in p.read_text(encoding="utf-8") or "toast." in p.read_text(encoding="utf-8"))]
    assert direct == []
