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


def test_unfinished_work_holds_back_the_automatic_refresh():
    """lib/update.ts refreshes an open page; what is only in memory must be marked data-keep."""
    src = {p.name: p.read_text(encoding="utf-8") for p in SRC.rglob("*.tsx")}
    assert [n for n, s in src.items() if 'type="file"' in s] == ["FilePick.tsx"]
    assert "data-keep={file" in src["FilePick.tsx"]
    assert [n for n, s in src.items() if s.count("{outcome && <") != s.count("{outcome && <div data-keep>")] == []
    assert all("data-scan data-keep={lines.length" in src[n] for n in ("StockMovement.tsx", "StockCount.tsx"))
    # Every request goes through lib/api.ts, which counts those that save something.
    fetches = [p.name for p in SRC.rglob("*.ts*") if re.search(r"\bfetch\(", p.read_text(encoding="utf-8"))]
    assert sorted(fetches) == ["api.ts", "update.ts"]


def test_served_page_names_its_build(tmp_path):
    """An open page compares these names to notice a new version, so they must never come from a cache."""
    from inventory.app import create_app
    r = create_app(str(tmp_path / "t.db")).test_client().get("/")
    assert re.search(rb"/assets/index-[\w-]+\.js", r.data) and re.search(rb"/assets/index-[\w-]+\.css", r.data)
    assert r.headers["Cache-Control"] == "no-cache"


def test_wording_is_select_not_tick():
    root = SRC.parent.parent
    files = [*SRC.rglob("*.ts*"), *(root / "inventory").glob("*.py")]
    assert [p.name for p in files if re.search(r"\b(un)?tick(s|ed|ing)?\b", p.read_text(encoding="utf-8"), re.IGNORECASE)] == []


def test_the_product_ledger_shows_the_branch_and_opens_a_card():
    s = (SRC / "pages" / "Product.tsx").read_text(encoding="utf-8")
    assert s.count("<TD className=\"font-medium\">{r.branch}</TD>") == 1 and "<EntryCard" in s
    assert "aria-expanded" not in s


def test_an_edit_is_confirmed_before_it_is_saved():
    s = (SRC / "components" / "EntryCard.tsx").read_text(encoding="utf-8")
    assert "onSubmit={ask}" in s and s.count("onClick={save}") == 1 and s.count("api.editMovement(") == 1
    assert "You are changing the stock quantity of" in s
    assert (SRC / "pages" / "History.tsx").read_text(encoding="utf-8").count("<EditLines m={m} />") == 2
