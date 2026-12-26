"""Rules for the screens that can be checked in their source."""
import re
from pathlib import Path

SRC = Path(__file__).parent.parent / "frontend" / "src"


def test_pop_ups_go_through_one_helper():
    """Every pop-up uses lib/notify.ts, so they all look and behave the same."""
    direct = [p.name for p in SRC.rglob("*.ts*")
              if p.name != "notify.ts" and ("toast(" in p.read_text(encoding="utf-8") or "toast." in p.read_text(encoding="utf-8"))]
    assert direct == []


def test_search_boxes_do_not_write_the_address_on_every_letter():
    """That loses letters at scanner speed; use useTyped (lib/qr.ts)."""
    bad = [p.name for p in SRC.rglob("*.tsx") if 'setParam("q", e.target.value)' in p.read_text(encoding="utf-8")]
    assert bad == []


def test_wording_is_select_not_tick():
    root = SRC.parent.parent
    files = [*SRC.rglob("*.ts*"), *(root / "inventory").glob("*.py")]
    assert [p.name for p in files if re.search(r"\b(un)?tick(s|ed|ing)?\b", p.read_text(encoding="utf-8"), re.IGNORECASE)] == []
