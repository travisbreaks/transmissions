"""Compare archive placement and publication across the built site and RSS.

Run from the repository after a production build. Dates in the source must
be checked against the historical evidence separately.
"""
from datetime import date, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import urlparse
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]


class Article(HTMLParser):
    def __init__(self):
        super().__init__()
        self.times, self.posted, self.schemas = [], [], []
        self.ld = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'time':
            self.times.append(attrs.get('datetime'))
        elif tag == 'meta' and attrs.get('property') == 'article:published_time':
            self.posted.append(attrs.get('content'))
        elif tag == 'script':
            self.ld = attrs.get('type') == 'application/ld+json'

    def handle_data(self, data):
        if self.ld:
            obj = json.loads(data)
            if obj.get('@type') == 'BlogPosting':
                self.schemas.append(obj.get('datePublished'))

    def handle_endtag(self, tag):
        if tag == 'script':
            self.ld = False


def check(dist):
    items = ElementTree.parse(dist / 'rss.xml').findall('channel/item')
    seen, archived = set(), 0
    for item in items:
        slug = urlparse(item.findtext('link')).path.rstrip('/').split('/')[-1]
        if not re.fullmatch('[a-z0-9-]+', slug) or slug in seen:
            raise ValueError(f'Duplicate or invalid feed address {slug!r}')
        seen.add(slug)
        # Read only the top-level ISO date fields in this project's frontmatter.
        raw = (ROOT / 'src/content/transmissions' / (slug + '.md')).read_text()
        fields = dict(re.findall(r'^(date|date_role|date_precision|published_date):[ \t]*([^\n#]+)',
                                 raw.split('\n---\n', 1)[0], re.M))
        fields = {k: v.strip().strip("\"'") for k, v in fields.items()}
        day = date.fromisoformat(fields['date']).isoformat()
        month = fields.get('date_precision') == 'month'
        archive = month or fields.get('date_role') == 'archive'
        placement = day[:7] if month else day
        publication = fields.get('published_date') if archive else day
        page = Article()
        page.feed((dist / slug / 'index.html').read_text())
        dates = [parsedate_to_datetime(pub.text).astimezone(timezone.utc).date().isoformat()
                 for pub in item.findall('pubDate')]
        expected = [publication] if publication else []
        if (not page.times or page.times[0] != placement or dates != expected
                or page.posted != expected or page.schemas != [publication]):
            raise ValueError(f'{slug}: check display, RSS, social and structured dates')
        if archive:
            archived += 1
            label = 'Archive month' if month else 'Archive date'
            content = item.findtext('{http://purl.org/rss/1.0/modules/content/}encoded') or ''
            if content.count(f'<p>{label} · {placement}</p>') != 1:
                raise ValueError(f'{slug}: missing or duplicate archive label')
    articles = {p.parent.name for p in dist.glob('[0-9]*/index.html')}
    if not seen or seen != articles:
        raise ValueError(f'Article and feed lists differ: {sorted(seen ^ articles)}')
    print(f'Publication metadata passed on {len(seen)} articles, including {archived} archive placements.')


if __name__ == '__main__':
    check(ROOT / 'dist')
