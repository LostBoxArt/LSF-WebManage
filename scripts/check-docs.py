"""Check relative manual links and match the HTTP reference to Express routes."""
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit

root = Path(__file__).resolve().parents[1]
errors = []
manuals = sorted((root / "docs").glob("*.md"))
index = (root / "docs/README.md").read_text()
for page in manuals:
    if page.name != "README.md" and f"]({page.name})" not in index:
        errors.append(f"{page.name} missing from docs/README.md")

pages = manuals + list(root.glob("*.md")) + [root / "tests/README.md", root / "TUI/README.md"]
for page in pages:
    for link in re.findall(r"\[[^]\n]*\]\(([^)\n]+)\)", page.read_text()):
        url = urlsplit(link)
        if url.scheme:
            continue
        target = (page.parent / unquote(url.path)).resolve() if url.path else page
        if root not in target.parents or not target.exists():
            errors.append(f"{page.name}: missing {link}")
        elif url.fragment and target.suffix == ".md":
            headings = re.findall(r"^#+ (.+)$", target.read_text(), re.M)
            anchors = {re.sub(r"[^\w -]", "", h.lower()).replace(" ", "-") for h in headings}
            if url.fragment not in anchors:
                errors.append(f"{page.name}: missing heading {link}")

server = root / "src/server"
app = (server / "app.js").read_text()
imports = dict(re.findall(r"import (\w+) from '(\./api/routes/[^']+)'", app))
routes = set()
for prefix, name in re.findall(r"app\.use\('(/api[^']*)', (\w+)\)", app):
    source = (server / imports[name]).read_text()
    for method, path in re.findall(r"router\.(get|post|put|patch|delete)\('([^']+)'", source):
        routes.add(method.upper() + " " + (prefix + path).rstrip("/"))
reference = (root / "docs/API-REFERENCE.md").read_text()
documented = set(re.findall(r"`((?:GET|POST|PUT|PATCH|DELETE) /api/[^`]+)`", reference))
errors.extend("Undocumented: " + route for route in sorted(routes - documented))
errors.extend("Unknown route: " + route for route in sorted(documented - routes))
if errors:
    raise SystemExit("\n".join(errors))
print(f"Checked {len(pages)} Markdown files and {len(routes)} API routes.")
