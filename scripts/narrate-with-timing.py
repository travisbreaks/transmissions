#!/usr/bin/env python3
"""
narrate-with-timing.py — George narration + word-level read-along sidecar.

Rebuilt durable 2026-07-12 (the original lived in a session scratchpad and was
lost with it). Produces the two files the ReadAlong system needs:

  public/<slug>.mp3          intro + body + outro, assembled with ffmpeg
  public/<slug>.timing.json  {version:1, voice:"george", words:[{w,s,e}...]}
                             BODY words only, ABSOLUTE times into the mp3

Contract with src/components/ReadAlong.astro (the consumer):
  - it whitespace-splits the rendered <p> text nodes and consumes characters
    against words[].w in order, so words MUST be exactly the whitespace-split
    tokens of every rendered paragraph, in document order
  - smart quotes / ellipsis differences are normalized client-side
  - any mismatch degrades silently to the plain player (word-count gate)

Credit discipline: every TTS chunk is cached in --work-dir keyed by a hash of
its text and voice settings. Reuse complete pairs. Verify any ambiguous or
interrupted request in account history before authorizing a subsequent run.
Add --plan-only to inspect the cache and quote without writing or connecting.
An unchanged body section can reuse its original files after a position change.
The quote identifies moved takes. Resolve any ambiguous matches before proceeding.
For an approved quote, --expect-plan ID refuses changed wording, voice settings,
reserve or missing sections before looking up credentials. An ID does not
authorize spending or certify a cached performance.
For approved requests from a worktree, --ledger can point at the existing
project ledger in the owning checkout.

Usage:
  python3 scripts/narrate-with-timing.py \
    --md src/content/transmissions/071-not-for-you-to-know.md \
    --slug 071-not-for-you-to-know \
    --number "seventy-one" --title "Not for You to Know" \
    --out-dir public --work-dir /tmp/narrate-071

Key: ELEVENLABS_API_KEY env var, or ELEVENLABS_API_KEY= line in CODE/.env.local.
"""

import argparse, base64, hashlib, json, os, re, subprocess, sys
from pathlib import Path

import requests

VOICE_ID = "Apa0qDTZZx6F8Azt5oFG"   # George (catalog voice; the transmissions narrator)
MODEL_ID = "eleven_v3"
# v3 stability is modal: 0.0 Creative / 0.5 Natural / 1.0 Robust. Natural is the
# narration setting (per the v3 prompting guide + our prior tag research).
VOICE_SETTINGS = {"stability": 0.5, "similarity_boost": 0.88, "style": 0.08}
OUTPUT_FORMAT = "mp3_44100_128"
CHUNK_CHAR_LIMIT = 3800             # size-based fallback chunking limit
MIN_CHUNK_CHARS = 250               # v3: prompts under ~250 chars go inconsistent
SEAM_GAP_S = 2.1                    # silence between body chunks (section seam; 0.35 too abrupt, 1.2/1.6 still tight; Boss-set 2026-07-21)
# Version 6 skips explicit inline narration-silent marks. Early uses of the
# feature in 001, 053 and 060 were recorded with the version 5 label.
EXTRACTOR_VERSION = 6               # 5 = heading marks stripped, <!-- narration:stop --> honored (2026-12-16); 4 = furniture blocks removed by a nesting-aware scanner, indented closes tolerated (2026-09-10); 3 = column-0 HTML blocks (div/figure/aside) dropped whole (2026-09-07); 2 = blockquote markers + inline backticks stripped (2026-09-06); 1 = neither
QUOTA_RESERVE = 25_000             # shared-account reserve, in characters
INTRO_GAP_S = 2.0                   # per the audio config: 2s intro/body + body/outro
ENV_LOCAL = Path("/Users/travisbonnet/code/CODE/.env.local")


def api_key() -> str:
    """First CURRENT key wins, in canon order: env, keychain (console store),
    CODE/.env.local (legacy file). A current ElevenLabs key starts with 'sk_';
    the 64-hex legacy format in CODE/.env.local (2026-03-10) is rejected by the
    API since September 2026 as 'API key ID used as API key', so a source that
    yields a non-sk_ value is skipped, not used."""
    candidates = []
    candidates.append(("env", os.environ.get("ELEVENLABS_API_KEY", "")))
    try:
        candidates.append(("keychain", subprocess.run(
            ["security", "find-generic-password", "-s", "ELEVENLABS_API_KEY", "-w"],
            capture_output=True, text=True, check=True).stdout.strip()))
    except (subprocess.CalledProcessError, FileNotFoundError):
        candidates.append(("keychain", ""))
    if ENV_LOCAL.exists():
        for line in ENV_LOCAL.read_text().splitlines():
            if line.startswith("ELEVENLABS_API_KEY="):
                candidates.append(("CODE/.env.local", line.split("=", 1)[1].strip().strip('"').strip("'")))
                break
    for src, key in candidates:
        if key.startswith("sk_"):
            return key
    found = [src for src, key in candidates if key]
    sys.exit("no current ELEVENLABS_API_KEY (must start with 'sk_'). "
             + (f"Found only legacy/invalid values in: {', '.join(found)}. " if found else "Nothing found in env, keychain, or CODE/.env.local. ")
             + "Mint a key in the ElevenLabs dashboard, then store it: "
             "security add-generic-password -s ELEVENLABS_API_KEY -a tadao -U -w")


FURNITURE_OPEN = re.compile(r"^<(div|figure|aside)\b|^<(blockquote) class\b", re.I)


def strip_furniture_blocks(text: str) -> str:
    """Remove HTML furniture blocks from the markdown: a block starts at a
    column-0 <div ...>, <figure ...>, <aside ...> or <blockquote class=...> line
    (the EP card in 049, the image figures, the terminal overlays) and ends at
    the close tag that balances it. Left in, their link text was narrated
    ("THOUGHTCRIMES EP, 6 tracks, Listen on SoundCloud", 2026-09-07).

    Nesting is tracked per tag name and the close may be indented, which the
    earlier column-0 regex got wrong (Riker, 2026-09-08: an indented </div>
    leaked promo text, or consumed essay prose up to the next column-0 close).
    A block that never balances is left in place with a warning rather than
    consumed to end of file. A bare <blockquote> (no class) is prose, not
    furniture, and is not touched here. Fixtures: scripts/test-narration-extract.py."""
    # Explicit, text-only inline decoration has no spoken word (053).
    text = re.sub(r'<span class="narration-silent">[^<>\n]*</span>', "", text)
    lines = text.split("\n")
    out, i = [], 0
    while i < len(lines):
        m = FURNITURE_OPEN.match(lines[i])
        if not m:
            out.append(lines[i]); i += 1
            continue
        tag = (m.group(1) or m.group(2)).lower()
        tag_re = re.compile(rf"<(/?){tag}\b[^>]*?(/?)>", re.I)
        depth, j, balanced = 0, i, False
        while j < len(lines):
            for t in tag_re.finditer(lines[j]):
                if t.group(1):
                    depth -= 1
                elif not t.group(2):
                    depth += 1
            j += 1
            if depth <= 0:
                balanced = True
                break
        if balanced:
            i = j  # drop lines i..j-1 (the block and its balancing close)
        else:
            print(f"warning: unbalanced <{tag}> block at line {i + 1} left in the narration text", file=sys.stderr)
            out.append(lines[i]); i += 1
    return "\n".join(out)


def extract_paragraphs(md_path: Path) -> list[str]:
    """Frontmatter, HTML comments, HTML blocks, and hr lines out; paragraphs in
    document order, with markdown link/emphasis syntax reduced to rendered text."""
    text = md_path.read_text(encoding="utf-8")
    # frontmatter
    m = re.match(r"^---\n.*?\n---\n", text, re.S)
    if m:
        text = text[m.end():]
    # HTML comments (multiline)
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    # HTML blocks: the audio player div, style, script (line-anchored greedy blocks)
    text = re.sub(r"<style.*?</style>", "", text, flags=re.S | re.I)
    text = re.sub(r"<script.*?</script>", "", text, flags=re.S | re.I)
    text = re.sub(r"<div class=\"listen-player\".*?</div>\s*</div>\s*</div>", "", text, flags=re.S)
    text = strip_furniture_blocks(text)
    # any remaining html tags render as inline/invisible; strip tags, keep inner text
    text = re.sub(r"<[^>\n]+>", "", text)
    # Blockquote markers are markdown syntax, not prose: strip them per line so
    # "> quoted" narrates as "quoted", and a lone ">" line becomes a paragraph
    # break (matching the <blockquote><p>..</p><p>..</p></blockquote> the site
    # renders). Left in, they reached the sidecar as ">" tokens (072, 2026-09-06).
    # Nested ("> > x", ">> x") and up-to-3-space-indented markers count too.
    text = re.sub(r"^[ \t]{0,3}(?:>[ \t]?)+", "", text, flags=re.M)
    paras = []
    for block in re.split(r"\n\s*\n", text):
        block = block.strip()
        if not block or block == "---":
            continue
        # markdown links [text](url) -> text ; emphasis markers dropped
        block = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", block)
        block = re.sub(r"([*_]{1,2})(\S(?:.*?\S)??)\1", r"\2", block)
        # "## Heading" renders as Heading: the marks are markup, not prose
        block = re.sub(r"^#{1,6}[ \t]+", "", block)
        # inline code `x` renders as x: the backticks are markup, not prose
        block = re.sub(r"`([^`]*)`", r"\1", block)
        # collapse internal newlines/whitespace the way HTML rendering does
        block = re.sub(r"\s+", " ", block)
        paras.append(block)
    return paras


def chunk_paragraphs(paras: list[str]) -> list[str]:
    chunks, cur = [], ""
    for p in paras:
        cand = (cur + "\n\n" + p) if cur else p
        if len(cand) > CHUNK_CHAR_LIMIT and cur:
            chunks.append(cur)
            cur = p
        else:
            cur = cand
    if cur:
        chunks.append(cur)
    return chunks


def extract_sections(md_path: Path, stop_at_sources: bool) -> list[list[str]]:
    """Like extract_paragraphs but preserves the essay's --- section structure:
    returns a list of sections, each a list of paragraphs. Optionally stops at
    the **Sources** block (narration should not read the bibliography; the
    ReadAlong client tolerates a sidecar that ends before the page does)."""
    text = md_path.read_text(encoding="utf-8")
    m = re.match(r"^---\n.*?\n---\n", text, re.S)
    if m:
        text = text[m.end():]
    # An explicit <!-- narration:stop --> ends the narration like **Sources**
    # does: link-only footers stay on the page and out of the voice.
    if stop_at_sources:
        text = re.split(r"<!--\s*narration:stop\s*-->", text, maxsplit=1)[0]
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    text = re.sub(r"<style.*?</style>", "", text, flags=re.S | re.I)
    text = re.sub(r"<script.*?</script>", "", text, flags=re.S | re.I)
    text = re.sub(r"<div class=\"listen-player\".*?</div>\s*</div>\s*</div>", "", text, flags=re.S)
    text = strip_furniture_blocks(text)
    text = re.sub(r"<[^>\n]+>", "", text)
    # Blockquote markers are markdown syntax, not prose: strip them per line so
    # "> quoted" narrates as "quoted", and a lone ">" line becomes a paragraph
    # break (matching the <blockquote><p>..</p><p>..</p></blockquote> the site
    # renders). Left in, they reached the sidecar as ">" tokens (072, 2026-09-06).
    # Nested ("> > x", ">> x") and up-to-3-space-indented markers count too.
    text = re.sub(r"^[ \t]{0,3}(?:>[ \t]?)+", "", text, flags=re.M)
    sections, cur = [], []
    stopped = False
    for block in re.split(r"\n\s*\n", text):
        block = block.strip()
        if not block:
            continue
        if block == "---":
            if cur:
                sections.append(cur)
                cur = []
            continue
        if stop_at_sources and re.match(r"\*\*Sources\*\*", block):
            stopped = True
            break
        block = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r"\1", block)
        block = re.sub(r"([*_]{1,2})(\S(?:.*?\S)??)\1", r"\2", block)
        # "## Heading" renders as Heading: the marks are markup, not prose
        block = re.sub(r"^#{1,6}[ \t]+", "", block)
        # inline code `x` renders as x: the backticks are markup, not prose
        block = re.sub(r"`([^`]*)`", r"\1", block)
        block = re.sub(r"\s+", " ", block)
        cur.append(block)
    if cur and not stopped:
        sections.append(cur)
    elif cur and stopped:
        sections.append(cur)
    return sections


def chunk_sections(sections: list[list[str]]) -> list[str]:
    """One chunk per essay section (prosody resets belong at section breaks).
    Sections under MIN_CHUNK_CHARS merge into the previous chunk (v3 gets
    inconsistent below ~250 chars); oversize sections fall back to size splits."""
    chunks = []
    for sec in sections:
        text = "\n\n".join(sec)
        if len(text) > CHUNK_CHAR_LIMIT:
            chunks.extend(chunk_paragraphs(sec))
        elif chunks and len(text) < MIN_CHUNK_CHARS:
            chunks[-1] = chunks[-1] + "\n\n" + text
        else:
            chunks.append(text)
    # a too-small FIRST chunk has no previous neighbor: merge it forward
    if len(chunks) > 1 and len(chunks[0]) < MIN_CHUNK_CHARS:
        chunks[1] = chunks[0] + "\n\n" + chunks[1]
        chunks.pop(0)
    return chunks


def quota(key: str, label: str) -> dict | None:
    """Print the account's character quota (tier, used/limit, remaining, reset
    date). Called before a run (so the bill is judged against what is left) and
    after it (so the observed account usage change is on the record).
    Boss-mandated 2026-09-07."""
    if key == "cache-only":
        return None
    try:
        import datetime
        r = requests.get("https://api.elevenlabs.io/v1/user/subscription",
                         headers={"xi-api-key": key}, timeout=30, allow_redirects=False)
        if r.status_code != 200:
            raise ValueError("quota HTTP error")
        d = r.json()
        used, limit = d["character_count"], d["character_limit"]
        if type(used) is not int or type(limit) is not int or used < 0 or limit <= 0:
            raise ValueError("invalid quota")
        reset = d.get("next_character_count_reset_unix")
        import time
        if type(reset) is not int or reset <= time.time():
            raise ValueError("unknown or expired cycle")
        reset_s = datetime.datetime.fromtimestamp(reset).strftime("%Y-%m-%d %H:%M") if reset else "unknown"
        print(f"quota {label}: {d.get('tier')} tier, {used:,} of {limit:,} chars used, "
              f"{limit - used:,} remaining, resets {reset_s}")
        return d
    except Exception as e:
        print(f"quota {label}: unavailable ({type(e).__name__})")
        return None


def cache_key(text: str) -> str:
    """Cache identity of one chunk: its text + voice/model/settings/format.
    The narrator uses the existing tagless, context-free v3 request.
    Keep identity independent of neighbouring sections.
    scripts/rebuild-narration-cache.py writes cache entries under this key from
    a shipped mp3 + sidecar, so old narrations can be edited one section at a time."""
    return hashlib.sha256(
        json.dumps([text, VOICE_ID, MODEL_ID, VOICE_SETTINGS, OUTPUT_FORMAT]).encode()
    ).hexdigest()[:16]


def validate_timing(text: str, alignment: dict, tag: str):
    """Check the same rounded words that will be consumed by ReadAlong."""
    import math
    try:
        chars = alignment["characters"]
        starts = alignment["character_start_times_seconds"]
        ends = alignment["character_end_times_seconds"]
        if not all(isinstance(v, list) and len(v) == len(text) for v in (chars, starts, ends)):
            raise ValueError
        if chars != list(text):
            raise ValueError
        previous_start = 0
        for s, e in zip(starts, ends):
            if not all(type(t) in (int, float) and math.isfinite(t) for t in (s, e)):
                raise ValueError
            if not previous_start <= s <= e:
                raise ValueError
            previous_start = s
        # Equal times for a single character can be normal. The whole
        # displayed word must last at least one millisecond after rounding.
        words = words_from_alignment(text, alignment)
        if not words:
            raise ValueError
        previous_end = 0
        for word in words:
            if not previous_end <= word["s"] < word["e"]:
                raise ValueError
            previous_end = word["e"]
    except (ValueError, KeyError, TypeError, OverflowError):
        sys.exit(f"{tag}: damaged timing, inspect saved pair before continuing")


def take_paths(work: Path, tag: str, text: str):
    name = f"{tag}-{cache_key(text)}"
    return work / f"{name}.mp3", work / f"{name}.alignment.json"


def cached_size(path: Path):
    """Return None only for a missing file. Reject links (including broken ones) and devices."""
    import stat
    try:
        info = path.lstat()
    except FileNotFoundError:
        return None
    if not stat.S_ISREG(info.st_mode):
        sys.exit(f"{path.name}: unsafe cache entry, expected a regular file")
    return info.st_size


def moved_body(work: Path, tag: str, text: str):
    """Find one source slot in this work directory, never a neighboring essay.

    Look for either half of a pair so a partial take cannot silently turn into
    a new purchase. The hash includes the entire text and request settings.
    """
    pattern = re.compile(rf"(body[0-9]+)-{cache_key(text)}\.(?:mp3|alignment\.json)")
    try:
        slots = {m[1] for p in work.iterdir() if (m := pattern.fullmatch(p.name))}
    except FileNotFoundError:
        return None
    if len(slots) > 1:
        sys.exit(f"{tag}: ambiguous cached takes {', '.join(sorted(slots))}, inspect before continuing")
    return next(iter(slots), None)


def cached_take(work: Path, tag: str, text: str, want_alignment: bool):
    """Prefer the exact slot, then a unique moved body. Validate either before reuse."""
    if work.is_symlink():
        sys.exit("refusing a symlinked work directory")
    mp3, alj = take_paths(work, tag, text)
    audio = cached_size(mp3)
    timing = cached_size(alj) if want_alignment else None
    if audio is None and timing is None:
        if not want_alignment or not re.fullmatch(r"body[0-9]+", tag):
            return None
        source = moved_body(work, tag, text)
        if source is None:
            return None
        mp3, alj = take_paths(work, source, text)
        audio, timing = cached_size(mp3), cached_size(alj)
    if audio is None or (want_alignment and timing is None):
        sys.exit(f"{tag}: incomplete cached pair, inspect before replacing")
    try:
        if not audio:
            sys.exit(f"{tag}: empty cached file, inspect before continuing")
        align = json.loads(alj.read_text()) if want_alignment else None
    except (OSError, ValueError):
        sys.exit(f"{tag}: damaged cached pair, inspect before replacing")
    if want_alignment:
        validate_timing(text, align, tag)
    return mp3, align


def tts(text: str, key: str, work: Path, tag: str, want_alignment: bool, *, plan, attempted,
        expected_take=None):
    """Read the cache or try a preflighted chunk exactly once in this run."""
    cached = cached_take(work, tag, text, want_alignment)
    if expected_take is not None and (not cached or cached[0] != expected_take):
        sys.exit(f"{tag}: quoted take changed, unplanned substitution or purchase refused")
    if cached:
        print(f"  [cache] {tag} ({len(text)} chars)")
        return cached
    # A preflighted hit can vanish. Never send its text or expand the quote.
    if key == "cache-only" or (tag, text) not in plan or tag in attempted:
        sys.exit(f"{tag}: unplanned or repeated request refused")
    mp3, alj = take_paths(work, tag, text)
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{VOICE_ID}/with-timestamps?output_format={OUTPUT_FORMAT}"
    body = {"text": text, "model_id": MODEL_ID, "voice_settings": VOICE_SETTINGS}
    # One direct v3 request. A failed or redirected POST may already have cost credits.
    attempted[tag] = len(text)
    r = requests.post(url, headers={"xi-api-key": key, "content-type": "application/json"},
                      json=body, timeout=600, allow_redirects=False)
    if r.status_code != 200:
        sys.exit(f"TTS failed for {tag}: HTTP {r.status_code}")
    data = r.json()
    # Never overwrite a cache entry or follow a file link that appeared during the request.
    if work.is_symlink() or (want_alignment and cached_size(alj) is not None):
        sys.exit(f"{tag}: cache changed during request, inspect before continuing")
    payload = base64.b64decode(data["audio_base64"])
    with mp3.open("xb") as f:
        f.write(payload)
    align = data.get("alignment")
    if want_alignment:
        if align is None:
            sys.exit(f"{tag}: no alignment in response (model {MODEL_ID})")
        with alj.open("x") as f:
            f.write(json.dumps(align))
        # Keep the response for inspection. Do not buy the next section
        # if the section just received would disable highlighting.
        validate_timing(text, align, tag)
    if not mp3.stat().st_size:
        sys.exit(f"{tag}: empty response, inspect before continuing")
    print(f"  [tts]   {tag} ({len(text)} chars) -> {mp3.name}")
    return mp3, align


def words_from_alignment(text: str, align: dict) -> list[dict]:
    """Whitespace-split tokens with (start, end) from per-char times.
    Asserts the token stream equals text.split() (the ReadAlong contract)."""
    chars = align["characters"]
    starts = align["character_start_times_seconds"]
    ends = align["character_end_times_seconds"]
    words, buf, s0, e0 = [], "", None, None
    for c, s, e in zip(chars, starts, ends):
        if c.isspace():
            if buf:
                words.append({"w": buf, "s": round(s0, 3), "e": round(e0, 3)})
                buf, s0, e0 = "", None, None
        else:
            if not buf:
                s0 = s
            buf += c
            e0 = e
    if buf:
        words.append({"w": buf, "s": round(s0, 3), "e": round(e0, 3)})
    expect = text.split()
    got = [w["w"] for w in words]
    if got != expect:
        # find first divergence for the error message
        i = next((k for k in range(min(len(got), len(expect))) if got[k] != expect[k]), min(len(got), len(expect)))
        sys.exit(
            f"alignment token mismatch at {i}: got {got[i:i+3]!r} expected {expect[i:i+3]!r} "
            f"(counts {len(got)} vs {len(expect)})"
        )
    # v3 audio tags ([thoughtful], [sighs], ...) are TTS directives, not page
    # text: drop them from the sidecar so the client word map stays aligned
    # with the rendered essay.
    return [w for w in words if not re.fullmatch(r"\[[^\]]+\]", w["w"])]


def duration(mp3: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=nw=1:nk=1", str(mp3)],
        capture_output=True, text=True, check=True,
    )
    return float(out.stdout.strip())


def make_silence(work: Path, secs: float) -> Path:
    p = work / f"sil-{secs}.mp3"
    if not p.exists():
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-f", "lavfi",
             "-i", "anullsrc=r=44100:cl=mono", "-t", str(secs),
             "-c:a", "libmp3lame", "-b:a", "128k", str(p)],
            check=True,
        )
    return p


def concat(files: list[Path], out: Path):
    args = ["ffmpeg", "-y", "-v", "error"]
    for f in files:
        args += ["-i", str(f)]
    n = len(files)
    fc = "".join(f"[{i}:a]" for i in range(n)) + f"concat=n={n}:v=0:a=1[out]"
    args += ["-filter_complex", fc, "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "128k", str(out)]
    subprocess.run(args, check=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--md", required=True)
    ap.add_argument("--slug", required=True)
    ap.add_argument("--number", required=True, help='spoken number, e.g. "seventy-one"')
    ap.add_argument("--title", required=True, help='spoken title, e.g. "Not for You to Know"')
    ap.add_argument("--out-dir", default="public")
    ap.add_argument("--work-dir", required=True)
    ap.add_argument("--stop-at-sources", action="store_true",
                    help="exclude the **Sources** block (and beyond) from narration")
    ap.add_argument("--section-chunks", action="store_true",
                    help="one chunk per --- section (prosody seams at section breaks)")
    modes = ap.add_mutually_exclusive_group()
    modes.add_argument("--plan-only", action="store_true",
                       help="validate cached takes and quote missing chunks without writing or connecting")
    modes.add_argument("--cache-only", action="store_true",
                       help="assemble from cache only, refusing an incomplete cache before credential lookup")
    ap.add_argument("--ledger", type=Path,
                    help="existing writable narration ledger for approved runs from a separate worktree")
    ap.add_argument("--expect-plan", help="refuse any difference from this --plan-only quote")
    ap.add_argument("--reserve", type=int, default=QUOTA_RESERVE,
                    help="characters reserved for other projects (change only on the writer's word)")
    args = ap.parse_args()
    if args.reserve < 0:
        ap.error("--reserve must be nonnegative")

    work = Path(args.work_dir)
    out_dir = Path(args.out_dir)

    if args.section_chunks or args.stop_at_sources:
        sections = extract_sections(Path(args.md), stop_at_sources=args.stop_at_sources)
        paras = [p for sec in sections for p in sec]
        chunks = chunk_sections(sections) if args.section_chunks else chunk_paragraphs(paras)
    else:
        paras = extract_paragraphs(Path(args.md))
        chunks = chunk_paragraphs(paras)
    body_chars = sum(len(p) for p in paras)
    print(f"body: {len(paras)} paragraphs, {body_chars} chars, {len(chunks)} chunks "
          f"(sizes {[len(c) for c in chunks]})")

    intro_text = f"Transmission. Number {args.number}. {args.title}."
    outro_text = (f"Thus concludes our transmission on {args.title}. This has been a "
                  f"narration brought to you by travisbreaks.org. Hope you have enjoyed it.")

    if not chunks or any(not ch.strip() for ch in chunks):
        sys.exit("empty body, refusing narration")

    # Freeze the quote before looking up any credentials. A lone body file
    # can be a paid take. Do not automatically replace it.
    takes = [("intro", intro_text, False)]
    takes.extend((f"body{i}", ch, True) for i, ch in enumerate(chunks))
    takes.append(("outro", outro_text, False))
    missing, selected, moved = [], {}, {}
    for tag, text, aligned in takes:
        cached = cached_take(work, tag, text, aligned)
        if cached is None:
            missing.append((tag, text))
        else:
            selected[tag] = cached[0]
            source = cached[0].name.partition("-")[0]
            if source != tag:
                moved[tag] = source
                print(f"  reuse {tag} from {source}")
    plan = frozenset(missing)
    need = sum(len(t) for _, t in missing)
    print(f"estimated: {len(missing)} chunk(s), {need} chars"
          + (": " + ", ".join(tag for tag, _ in missing) if missing else " (all cached)"))
    # A count alone cannot distinguish a different essay of the same length.
    # Include the exact request settings and cache misses in section order.
    identity = [args.slug, args.reserve, VOICE_ID, MODEL_ID, VOICE_SETTINGS, OUTPUT_FORMAT,
                [(tag, text, (tag, text) in plan) for tag, text, _ in takes]]
    if moved:
        identity.append(moved)
    digest = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()
    plan_id = f"{need}-{digest[:24]}"
    print(f"plan: {plan_id}")
    if args.expect_plan is not None and args.expect_plan != plan_id:
        sys.exit("narration plan changed, review a new --plan-only quote")
    if args.plan_only:
        for tag, text, _ in takes:
            print(f"  {'missing' if (tag, text) in plan else 'cached':7} {tag}: {len(text)} chars")
        return
    if args.cache_only and missing:
        sys.exit("--cache-only: cache is incomplete; refusing to call TTS")
    ledger = args.ledger or Path(__file__).resolve().parent.parent / "narration-ledger.jsonl"
    if missing and args.ledger and not (ledger.is_file() and os.access(ledger, os.W_OK)):
        sys.exit("--ledger must point to an existing writable file, refusing TTS")
    work.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)
    key = api_key() if missing else "cache-only"
    q0 = quota(key, "before") if missing else None
    if missing:
        if q0 is None:
            sys.exit("no verified quota, refusing TTS")
        left = q0["character_limit"] - q0["character_count"]
        if need > left - args.reserve:
            sys.exit(f"estimated {need:,} chars, {left:,} left with {args.reserve:,} reserved, refusing")

    def ledger_append(entry: dict) -> None:
        import time
        entry = {"at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "slug": args.slug, **entry}
        with ledger.open("a") as f:
            f.write(json.dumps(entry) + "\n")

    def usage_change(q_after) -> int | None:
        if not q_after or not q0:
            return None
        if q_after.get("next_character_count_reset_unix") != q0.get("next_character_count_reset_unix"):
            return None
        delta = q_after["character_count"] - q0["character_count"]
        return delta if delta >= 0 else None

    attempted = {}

    def fetch(text, tag, aligned=False):
        import time
        if (tag, text) in plan and time.time() >= q0["next_character_count_reset_unix"]:
            sys.exit("quota period changed, refusing the remaining requests")
        return tts(text, key, work, tag, aligned, plan=plan, attempted=attempted,
                   expected_take=selected.get(tag))

    def counts():
        return {"plan_id": plan_id, "chunks_planned": len(plan), "chars_planned": need, "reserve": args.reserve,
                "attempted_tags": list(attempted), "chunks_requested": len(attempted),
                "chars_requested": sum(attempted.values())}

    try:
        intro_mp3, _ = fetch(intro_text, "intro")
        chunk_files, chunk_aligns = [], []
        for i, ch in enumerate(chunks):
            f, al = fetch(ch, f"body{i}", True)
            chunk_files.append(f)
            chunk_aligns.append(al)
        outro_mp3, _ = fetch(outro_text, "outro")
        words, total = assemble(args, work, out_dir, paras, chunks, intro_mp3, chunk_files, chunk_aligns, outro_mp3)
    except (Exception, KeyboardInterrupt, SystemExit) as e:
        if attempted:
            qf = quota(key, "after (failed run)")
            ledger_append({"kind": "failed-run", "error": type(e).__name__, **counts(),
                           "account_counter_provisional": True,
                           "account_usage_change": usage_change(qf),
                           "quota_after": None if not qf else {"used": qf["character_count"], "limit": qf["character_limit"],
                                                               "resets_unix": qf.get("next_character_count_reset_unix")}})
        raise

    if not attempted:
        print("ledger: no TTS requests")
        return
    q1 = quota(key, "after")
    delta = usage_change(q1)
    if delta == 0:
        # the subscription counter can lag the TTS calls by seconds (2026-09-10:
        # a 620-char run read +0 immediately and +620 a minute later)
        import time as _t
        _t.sleep(8)
        q1 = quota(key, "after (re-read)")
        delta = usage_change(q1)
    if delta is not None:
        # An interval measurement of the account, not necessarily this run's
        # charge: anything else using the key in the window lands in it too.
        print(f"observed account usage change over this run: {delta:,} chars "
              f"(attempted {sum(attempted.values()):,})")
    # Per-transmission usage ledger (Boss-mandated 2026-09-07): one JSON line per
    # run, so spend per piece is on the record and future runs can be predicted.
    # "chars_requested" counts attempts. "chars_billed_account_delta" is the
    # observed account usage change over the run (kept separate on purpose).
    ledger_append({"kind": "run", **counts(), "account_counter_provisional": True,
                   "chars_billed_account_delta": delta, "body_chars": body_chars, "words": len(words),
                   "minutes": round(total / 60, 1),
                   "quota_after": None if not q1 else {"used": q1.get("character_count"), "limit": q1.get("character_limit"),
                                                       "resets_unix": q1.get("next_character_count_reset_unix")}})
    print(f"ledger: appended to {ledger.name}")


def assemble(args, work, out_dir, paras, chunks, intro_mp3, chunk_files, chunk_aligns, outro_mp3):
    # absolute word times: intro + 2s, then each chunk offset by prior durations + seams
    words, offset = [], duration(intro_mp3) + INTRO_GAP_S
    for i, (ch, f, al) in enumerate(zip(chunks, chunk_files, chunk_aligns)):
        for w in words_from_alignment(ch, al):
            words.append({"w": w["w"], "s": round(w["s"] + offset, 3), "e": round(w["e"] + offset, 3)})
        offset += duration(f)
        if i < len(chunks) - 1:
            offset += SEAM_GAP_S

    # assemble: intro | 2s | c0 | seam | c1 ... | 2s | outro
    sil2 = make_silence(work, INTRO_GAP_S)
    seam = make_silence(work, SEAM_GAP_S)
    seq = [intro_mp3, sil2]
    for i, f in enumerate(chunk_files):
        seq.append(f)
        if i < len(chunk_files) - 1:
            seq.append(seam)
    seq += [sil2, outro_mp3]
    final_mp3 = out_dir / f"{args.slug}.mp3"
    concat(seq, final_mp3)

    # Identity: the sidecar names its slug and the sha256 of the exact prose it
    # was generated from, so a sidecar can be matched to (or rejected against)
    # the accepted text instead of being assumed current.
    # "extractor" is the extraction-rules version (bump when extract_* changes
    # what text a given markdown yields); "audio_sha256" binds the sidecar to
    # the exact mp3 it was timed against.
    source_sha256 = hashlib.sha256("\n\n".join(paras).encode("utf-8")).hexdigest()
    audio_sha256 = hashlib.sha256(final_mp3.read_bytes()).hexdigest()
    sidecar = out_dir / f"{args.slug}.timing.json"
    sidecar.write_text(json.dumps({"version": 1, "voice": "george", "slug": args.slug,
                                   "extractor": EXTRACTOR_VERSION,
                                   "source_sha256": source_sha256,
                                   "audio_sha256": audio_sha256, "words": words}))

    total = duration(final_mp3)
    print(f"done: {final_mp3} ({total/60:.1f} min), {sidecar} ({len(words)} words)")
    return words, total


if __name__ == "__main__":
    main()
