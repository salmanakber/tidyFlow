#!/usr/bin/env python3
"""One-shot fix for malformed Google Calendar / Xero env lines on the server."""
from pathlib import Path
import re

p = Path(".env")
text = p.read_text()

# CLIENT_ID accidentally had secret glued after .apps.googleusercontent.com
text2, n = re.subn(
    r"^(GOOGLE_CALENDAR_CLIENT_ID=)(.+?\.apps\.googleusercontent\.com)(GOCSPX-.+)$",
    r"\1\2",
    text,
    count=1,
    flags=re.M,
)
if n:
    text = text2
    print("fixed: GOOGLE_CALENDAR_CLIENT_ID (removed glued secret)")
else:
    print("GOOGLE_CALENDAR_CLIENT_ID: no glued-secret pattern found")

# Ensure secret line exists and is not empty
if not re.search(r"^GOOGLE_CALENDAR_CLIENT_SECRET=\S+", text, re.M):
    print("WARN: GOOGLE_CALENDAR_CLIENT_SECRET missing or empty")

# Quote Xero secret when it starts with -
text3, n2 = re.subn(
    r'^XERO_CLIENT_SECRET=(-[^\n"]+)$',
    r'XERO_CLIENT_SECRET="\1"',
    text,
    count=1,
    flags=re.M,
)
if n2:
    text = text3
    print("fixed: quoted XERO_CLIENT_SECRET")
else:
    print("XERO_CLIENT_SECRET: already quoted or does not start with -")

p.write_text(text)

for line in p.read_text().splitlines():
    if line.startswith("GOOGLE_CALENDAR_CLIENT_ID="):
        v = line.split("=", 1)[1]
        print("CLIENT_ID ok ends:", v[-32:])
        print("CLIENT_ID contains GOCSPX:", "GOCSPX" in v)
    if line.startswith("GOOGLE_CALENDAR_CLIENT_SECRET="):
        print("SECRET present:", bool(line.split("=", 1)[1].strip()))
    if line.startswith("XERO_CLIENT_SECRET="):
        print("XERO secret starts:", line.split("=", 1)[1][:2])
