"""Generate redirects for the original GitHub Pages site."""

from pathlib import Path
from urllib.parse import quote
from html import escape
import json
import shutil

root = Path(__file__).resolve().parents[1]
source = root / "site"
destination = root / "legacy-site"
origin = "https://cli-ping-dev.github.io/"

if not (source / "index.html").is_file():
    raise SystemExit("Build the website first.")

shutil.copytree(source, destination)

count = 0

for page in destination.rglob("*.html"):
    relative = page.relative_to(destination).as_posix()

    if relative in ("404.html", "google6a8cc152a0e1468a.html"):
        continue

    if relative.endswith("index.html"):
        relative = relative[:-len("index.html")]

    target = origin + quote(relative, safe="/")
    escaped = escape(target, quote=True)

    page.write_text(
        f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>cli-ping has moved</title>
<link rel="canonical" href="{escaped}">
<meta http-equiv="refresh" content="0; url={escaped}">
<script>
location.replace({json.dumps(target)} + location.search + location.hash);
</script>
</head>
<body>
<p>cli-ping has moved to <a href="{escaped}">{escaped}</a>.</p>
</body>
</html>
""",
        encoding="utf-8",
    )

    count += 1

if count == 0:
    raise SystemExit("No redirect pages generated.")

print(f"Generated {count} redirect pages.")