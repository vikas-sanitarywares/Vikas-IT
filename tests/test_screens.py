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
    assert s.count("<TD cell=\"plain\" className=\"font-medium\">{r.branch}</TD>") == 1 and "<EntryCard" in s
    assert "aria-expanded" not in s


def test_an_edit_is_confirmed_before_it_is_saved():
    s = (SRC / "components" / "EntryCard.tsx").read_text(encoding="utf-8")
    assert "onSubmit={ask}" in s and s.count("onClick={save}") == 1 and s.count("api.editMovement(") == 1
    assert "You are changing the stock quantity of" in s
    assert (SRC / "pages" / "History.tsx").read_text(encoding="utf-8").count("<EditLines m={m} />") == 2


def test_every_list_works_on_a_phone():
    """A list turns its rows into cards (stack) or says it moves sideways (scroll); a card names its values."""
    tag = r"<%s\b((?:[^<>{]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*)>"
    # Rows of a checked import file (code and name only) and the wide GST amounts.
    plain = {"ImportList.tsx", "ProductImport.tsx", "GstResult.tsx"}
    unsaid, unnamed = [], []
    for p in SRC.rglob("*.tsx"):
        s = p.read_text(encoding="utf-8").replace("=>", "")
        if p.name != "table.tsx":
            unsaid += [p.name for t in re.findall(tag % "Table", s) if not re.search(r"\b(stack|scroll)\b", t)]
        if p.name == "Settings.tsx":
            s = s[:s.index("function BarcodeImport")]
        if p.name not in plain:
            unnamed += [(p.name, t.strip()[:60]) for t in re.findall(tag % "TD", s) if not re.search(r"\b(label|cell|colSpan)=", t)]
    assert unsaid == [] and unnamed == []


def test_phone_cards_are_never_printed():
    """Paper is as narrow as a phone; a printed ledger must stay a table."""
    css = (SRC / "index.css").read_text(encoding="utf-8")
    rules = css[css.index("@media screen and (max-width: 767px) {"):]
    assert ".stack" not in css.replace(rules, "").replace("<Table stack>", "") and "@media" not in rules[10:]


def test_a_phone_does_not_open_its_keyboard_by_itself():
    """Input leaves out autoFocus on touch screens; a plain <input> has to ask lib/touch.ts itself."""
    s = (SRC / "pages" / "StockMovement.tsx").read_text(encoding="utf-8")
    assert "autoFocus={!isTouch()}" in s and "if (!isTouch()) setTimeout(() => scanRef.current?.focus()" in s
    assert "autoFocus && !isTouch()" in (SRC / "components" / "ui" / "primitives.tsx").read_text(encoding="utf-8")
    assert [p.name for p in SRC.rglob("*.tsx") if re.search(r"\.focus\(\)", p.read_text(encoding="utf-8"))] == ["StockMovement.tsx"]


def test_a_printed_list_fits_the_paper():
    """Paper can't be scrolled: the last column (Balance) of the ledger was cut off on upright A4."""
    css = (SRC / "index.css").read_text(encoding="utf-8")
    rules = css[css.index("@media print {"):css.index(".print-only { display: none; }")]
    assert "[data-table] { overflow: visible !important; max-height: none !important; }" in rules
    assert "width: auto !important; padding: 3px 5px !important" in rules
