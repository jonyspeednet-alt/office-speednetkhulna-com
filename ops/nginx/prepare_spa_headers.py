"""Stage header-only changes to existing nginx SPA sites; never install/reload."""
import argparse
import pathlib
import re

INCLUDE = "include /etc/nginx/snippets/office-spa-security-headers.conf;"
OLD_HEADERS = re.compile(
    r'^\s*add_header (?:X-Frame-Options|X-Content-Type-Options|Referrer-Policy) .*;\s*$',
    re.MULTILINE,
)


def harden(source):
    if INCLUDE in source:
        raise ValueError("Site already references the security include; review manually")
    source = OLD_HEADERS.sub('', source)
    source, servers = re.subn(r'^(\s*)server \{\s*$',
                             lambda m: m.group(0) + '\n    ' + INCLUDE,
                             source, flags=re.MULTILINE)
    if servers != 1:
        raise ValueError("Expected exactly one SPA server block")
    source, locations = re.subn(
        r'^(\s*)add_header Cache-Control [^\n]+$',
        lambda m: m.group(0) + '\n' + m.group(1) + INCLUDE,
        source, flags=re.MULTILINE,
    )
    if not locations:
        raise ValueError("Expected existing cache-header locations")
    return source, locations + servers


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=pathlib.Path)
    parser.add_argument('destination', type=pathlib.Path)
    args = parser.parse_args()
    result, count = harden(args.source.read_text())
    args.destination.write_text(result)
    print(f"Staged header includes: {count}; no installation or reload performed")
