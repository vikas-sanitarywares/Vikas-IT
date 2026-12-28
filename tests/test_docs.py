"""The documents must keep up with the code: each new file, table, screen and spec is listed."""
import re
from pathlib import Path

ROOT = Path(__file__).parent.parent


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


OVERVIEW = read("docs/architecture.md")


def test_every_file_is_in_the_overview():
    files = [*ROOT.glob("inventory/*.py"), *ROOT.glob("tests/test_*.py"),
             *ROOT.glob("frontend/src/pages/*"), *ROOT.glob("frontend/src/lib/*")]
    assert len(files) > 30
    assert [f.name for f in files if f.name != "__init__.py" and f.name not in OVERVIEW] == []


def test_every_table_is_in_the_overview():
    tables = set(re.findall(r"CREATE TABLE IF NOT EXISTS (\w+)", read("inventory/pg.py")))
    assert len(tables) > 10
    assert sorted(t for t in tables if f"`{t}`" not in OVERVIEW) == []


def test_every_screen_is_in_the_overview():
    screens = set(re.findall(r'path: *"(/[^"]*)"', read("frontend/src/main.tsx")))
    assert len(screens) > 10
    # A detail page may be covered by the row of its list.
    assert sorted(s for s in screens if f"`{s}`" not in OVERVIEW and f"`{s.rsplit('/:', 1)[0]}`" not in OVERVIEW) == []


def test_every_spec_is_listed_with_its_status():
    index = read("specs/README.md")
    wrong = []
    for spec in sorted(ROOT.glob("specs/[0-9]*/spec.md")):
        folder = spec.parent.name
        status = re.search(r"\*\*Status\*\*: *(Draft|Planned|In progress|Implemented)", spec.read_text(encoding="utf-8"))
        row = next((line for line in index.splitlines() if f"({folder}/spec.md)" in line), "")
        if not status or not row.rstrip().endswith(f"| {status[1]} |"):
            wrong.append(folder)
        tasks = spec.parent / "tasks.md"
        if status and status[1] == "Implemented" and tasks.exists() and "- [ ]" in tasks.read_text(encoding="utf-8"):
            wrong.append(f"{folder}: open tasks")
    assert wrong == []


def test_links_work():
    broken = []
    for doc in [ROOT / "README.md", ROOT / "docs/architecture.md", *ROOT.glob("specs/**/*.md")]:
        for link in re.findall(r"\]\(([^)#\s]+)", doc.read_text(encoding="utf-8")):
            if "://" not in link and not (doc.parent / link).exists():
                broken.append(f"{doc.relative_to(ROOT)}: {link}")
    assert broken == []
