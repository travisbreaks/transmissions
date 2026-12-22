"""Run with python3 -I -B scripts/test-narration-safety.py.

Exercise the actual CLI with an in-memory cache, ledger, account and fake takes.
No credentials, optional dependencies, media tools, network or disk writes.
"""
from contextlib import nullcontext, redirect_stderr, redirect_stdout
import importlib.util
import io
import json
from pathlib import Path, PurePosixPath
import stat
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch


START = "character_start_times_seconds"
END = "character_end_times_seconds"


def clock(text):
    return {"characters": list(text), START: [i / 10 for i in range(len(text))],
            END: [(i + 1) / 10 for i in range(len(text))]}


def defects():
    for key, index, value in (
        (START, 0, None), (START, 0, False), (START, 0, "0"), (START, 0, -.1),
        (START, 3, .01), (END, 0, float("inf")), (END, 0, float("nan")),
        (END, 3, .12), (END, 0, .201), (END, 0, .0001), (END, 0, 0), (END, 2, 10**400),
    ):
        bad = clock(BODY)
        bad[key][index] = value
        yield f"{key}[{index}]={value!r}", bad
    yield "collapsed", {"characters": [BODY], START: [0], END: [1]}
    yield "wrong array types", {"characters": BODY, START: [0] * len(BODY), END: [1] * len(BODY)}
    yield "different text", clock(BODY.upper())
    yield "missing timestamp", {**clock(BODY), START: [0]}
    yield "empty alignment", {}


BODY = "A little text."
INTRO = "Transmission. Number one. An Essay."
OUTRO = ("Thus concludes our transmission on An Essay. This has been a "
         "narration brought to you by travisbreaks.org. Hope you have enjoyed it.")
NEED = len(INTRO) + len(BODY) + len(OUTRO)


def account(used=50, limit=60_000):
    return {"character_limit": limit, "character_count": used,
            "next_character_count_reset_unix": 1_800_000_000}


def response(data, status=200):
    return SimpleNamespace(status_code=status, json=lambda: data)


class NarrationSafety(unittest.TestCase):
    def setUp(self):
        # No open(), path or network fallback in these doubles.
        me = self
        self.files, self.posts, self.reads, self.lookups = {}, [], [], []
        self.pre, self.post = response(account()), response(account(used=51))
        self.synthetic = response({"audio_base64": "stub", "alignment": clock(BODY)})
        self.ledger = io.StringIO()
        self.dirs, self.ledgers = [], []
        self.links = set()
        self.md = BODY
        self.stdout = io.StringIO()

        class MemoryPath(PurePosixPath):
            def resolve(self):
                return self

            def mkdir(self, **kwargs):
                me.dirs.append(str(self))

            def exists(self):
                return self.name in me.files

            is_file = exists

            def iterdir(self):
                return (self / name for name in set(me.files) | me.links)

            def is_symlink(self):
                return self.name in me.links

            def lstat(self):
                if self.is_symlink():
                    return SimpleNamespace(st_mode=stat.S_IFLNK)
                if not self.exists():
                    raise FileNotFoundError(self.name)
                return SimpleNamespace(st_mode=stat.S_IFREG, st_size=len(me.files[self.name]))

            def stat(self):
                return SimpleNamespace(st_size=len(me.files[self.name]))

            def read_text(self, **kwargs):
                if self.name == "fiction.md":
                    return me.md
                return me.files[self.name]

            def write_text(self, value):
                me.files[self.name] = value

            write_bytes = write_text

            def open(self, mode):
                if mode in ("x", "xb"):
                    if self.exists() or self.is_symlink():
                        raise FileExistsError(self.name)
                    return nullcontext(SimpleNamespace(write=self.write_text))
                me.assertEqual((self.name, mode), ("narration-ledger.jsonl", "a"))
                me.ledgers.append(str(self))
                return nullcontext(me.ledger)

        def get(url, **kwargs):
            self.assertIs(kwargs["allow_redirects"], False)
            self.reads.append(1)
            item = self.pre if len(self.reads) == 1 else self.post
            if isinstance(item, BaseException):
                raise item
            return item

        def submit(url, **kwargs):
            self.assertIs(kwargs["allow_redirects"], False)
            self.assertEqual(set(kwargs["json"]), {"text", "voice_settings", "model_id"})
            self.posts.append(kwargs["json"]["text"])
            if isinstance(self.synthetic, BaseException):
                raise self.synthetic
            return self.synthetic

        spec = importlib.util.spec_from_file_location(
            "narrator", Path(__file__).with_name("narrate-with-timing.py"))
        self.n = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, requests=SimpleNamespace(get=get, post=submit)):
            spec.loader.exec_module(self.n)
        self.n.Path = MemoryPath
        self.n.api_key = lambda: self.lookups.append(1) or object()
        self.n.os = SimpleNamespace(access=Mock(return_value=True), W_OK=2)
        self.n.assemble = Mock(return_value=([{}], 60))
        self.n.subprocess = SimpleNamespace()
        self.work = MemoryPath("memory")
        self.texts = {"intro": INTRO, "body0": BODY, "outro": OUTRO}

    def cached(self, tag, *, audio=True, timing=True):
        name = tag + "-" + self.n.cache_key(self.texts[tag])
        if audio:
            self.files[name + ".mp3"] = b"mock"
        if timing and tag.startswith("body"):
            self.files[name + ".alignment.json"] = json.dumps(clock(self.texts[tag]))

    def run_script(self, *extra):
        argv = ["fixture", "--md", "fiction.md", "--slug", "fiction", "--number", "one",
                "--title", "An Essay", "--work-dir", "memory", *extra]
        with patch.object(sys, "argv", argv), redirect_stdout(self.stdout), \
                redirect_stderr(io.StringIO()), patch("time.sleep"), patch("time.time", return_value=1_790_000_000):
            self.n.main()

    def row(self):
        lines = self.ledger.getvalue().splitlines()
        self.assertEqual(len(lines), 1)
        return json.loads(lines[0])

    def test_exact_default_and_success_ledger(self):
        self.pre = response(account(limit=50 + 25_000 + NEED))
        self.post = response(account(used=50 + NEED, limit=50 + 25_000 + NEED))
        self.run_script()
        self.assertEqual(self.posts, [INTRO, BODY, OUTRO])
        r = self.row()
        self.assertEqual(r["reserve"], 25_000)
        self.assertEqual((r["chars_planned"], r["chars_requested"], r["chars_billed_account_delta"]),
                         (NEED, NEED, NEED))
        self.assertEqual(r["attempted_tags"], ["intro", "body0", "outro"])
        self.assertEqual(r["kind"], "run")

    def test_one_over(self):
        self.pre = response(account(limit=50 + 25_000 + NEED - 1))
        with self.assertRaisesRegex(SystemExit, "reserved"):
            self.run_script()
        self.assertFalse(self.posts or self.ledger.getvalue())

    def test_reserve_override_and_zero(self):
        self.pre = response(account(limit=50 + NEED))
        with self.assertRaises(SystemExit):
            self.run_script("--reserve", "1")
        self.reads.clear()
        self.run_script("--reserve", "0")
        self.assertEqual(self.row()["reserve"], 0)

    def test_negative_and_noninteger_reserve(self):
        for invalid in ("-1", "1.5", "false"):
            with self.subTest(invalid=invalid), self.assertRaises(SystemExit):
                self.run_script("--reserve", invalid)
        self.assertFalse(self.lookups or self.reads or self.posts)

    def test_unknown_or_malformed_quota(self):
        bad = [TimeoutError(), response(account(), 403), response(account(), 302), response(None),
               response([]), response({}), response({"character_limit": 100_000}),
               response({"character_count": 0}), response(account(used=-1)),
               response(account(used=61_000)), response(account(used=True)),
               response(account(used=3.5)), response(account(used="1")),
               response(account(limit=None)), response(account(limit=-1)),
               response(account(limit=0)), response(account(limit=True))]
        for index, q in enumerate(bad):
            self.reads.clear()
            self.pre = q
            with self.subTest(case=index), self.assertRaises(SystemExit):
                self.run_script()
            self.assertEqual(len(self.reads), 1)
        self.assertFalse(self.posts or self.ledger.getvalue())

    def test_missing_or_expired_window(self):
        for value in (None, False, "1800000000", 1_790_000_000, 1_780_000_000):
            self.reads.clear()
            self.pre = response({**account(), "next_character_count_reset_unix": value})
            with self.subTest(reset=value), self.assertRaisesRegex(SystemExit, "no verified"):
                self.run_script()
        self.assertFalse(self.posts)

    def test_cycle_ends_mid_run(self):
        original = self.n.requests.post

        def change_cycle(*args, **kwargs):
            import time
            time.time.return_value = 1_800_000_001
            return original(*args, **kwargs)

        self.n.requests.post = change_cycle
        with self.assertRaisesRegex(SystemExit, "period changed"):
            self.run_script()
        self.assertEqual(self.posts, [INTRO])
        self.assertEqual(self.row()["attempted_tags"], ["intro"])
        self.assertTrue(self.row()["account_counter_provisional"])

    def test_corrupt_cache_before_any_payment(self):
        for invalid in ("not JSON", "{}", '{"characters":["X"]}', '{"characters":["A"]}'):
            self.files.clear()
            self.cached("body0")
            self.files[next(x for x in self.files if x.endswith(".json"))] = invalid
            with self.assertRaisesRegex(SystemExit, "damaged"):
                self.run_script()
        self.assertFalse(self.lookups or self.posts or self.reads)

    def test_empty_file(self):
        for tag in self.texts:
            self.files.clear()
            self.cached(tag)
            self.files[next(x for x in self.files if x.endswith(".mp3"))] = b""
            with self.assertRaisesRegex(SystemExit, "inspect"):
                self.run_script()
        self.assertFalse(self.lookups or self.posts or self.reads)

    def test_cache_only_incomplete(self):
        with self.assertRaises(SystemExit):
            self.run_script("--cache-only")
        self.assertFalse(self.lookups or self.reads or self.posts)

    def test_cache_hit_no_account(self):
        for tag in self.texts:
            self.cached(tag)
        self.n.quota = Mock(side_effect=AssertionError("unexpected quota lookup"))
        self.run_script("--cache-only")
        self.run_script()
        self.assertEqual(self.n.assemble.call_count, 2)
        self.assertFalse(self.lookups or self.reads or self.posts or self.ledger.getvalue())

    def test_orphan_before_account(self):
        for orphan in (True, False):
            self.files.clear()
            self.cached("body0", audio=orphan, timing=not orphan)
            with self.assertRaisesRegex(SystemExit, "incomplete cached pair"):
                self.run_script()
        self.assertFalse(self.lookups or self.reads or self.posts)

    def test_one_replacement_and_unrelated_account_delta(self):
        self.cached("intro")
        self.cached("outro")
        self.post = response(account(used=57))
        self.run_script()
        self.assertEqual(self.posts, [BODY])
        r = self.row()
        self.assertEqual((r["chunks_requested"], r["chars_requested"],
                          r["chars_billed_account_delta"]), (1, len(BODY), 7))

    def test_unpriced_hit_vanishes_after_first_post(self):
        self.cached("body0")
        original = self.n.requests.post

        def swap(*args, **kwargs):
            self.files.clear()
            return original(*args, **kwargs)

        self.n.requests.post = swap
        with self.assertRaisesRegex(SystemExit, "unplanned"):
            self.run_script()
        self.assertEqual(self.posts, [INTRO])
        r = self.row()
        self.assertEqual((r["chunks_planned"], r["chunks_requested"]), (2, 1))

    def test_planned_body_appears_during_run(self):
        original = self.n.requests.post

        def swap(*args, **kwargs):
            self.cached("body0")
            return original(*args, **kwargs)

        self.n.requests.post = swap
        self.run_script()
        r = self.row()
        self.assertEqual(self.posts, [INTRO, OUTRO])
        self.assertEqual((r["chars_planned"], r["chars_requested"]), (NEED, NEED - len(BODY)))

    def test_unique_tag_with_exact_text_and_cache_only_boundary(self):
        plan = frozenset([("body0", BODY)])
        attempted = {}

        def call(text=BODY, key=None, tag="body0"):
            self.n.tts(text, key or object(), self.work, tag, True, plan=plan, attempted=attempted)

        with redirect_stdout(io.StringIO()):
            for params in ({"tag": "body1"}, {"text": BODY + "!"}, {"key": "cache-only"}):
                with self.subTest(params=params), self.assertRaisesRegex(SystemExit, "unplanned"):
                    call(**params)
            self.assertFalse(self.posts)
            call()
            self.files.clear()
            with self.assertRaisesRegex(SystemExit, "repeated"):
                call()
        self.assertEqual(self.posts, [BODY])

    def test_no_repeat_on_error(self):
        self.cached("intro")
        for code in (301, 307, 400, 403, 429, 500, 503):
            self.posts.clear()
            self.reads.clear()
            self.ledger = io.StringIO()
            self.synthetic = response({}, code)
            with self.subTest(code=code), self.assertRaisesRegex(SystemExit, str(code)):
                self.run_script()
            self.assertEqual(self.posts, [BODY])
            r = self.row()
            self.assertEqual((r["kind"], r["chunks_planned"], r["chunks_requested"],
                              r["chars_requested"]), ("failed-run", 2, 1, len(BODY)))

    def test_response_lost_and_post_balance_unavailable(self):
        self.synthetic = TimeoutError("untrusted details")
        self.post = RuntimeError()
        with self.assertRaises(TimeoutError):
            self.run_script()
        r = self.row()
        self.assertEqual(len(self.posts), 1)
        self.assertEqual((r["chars_planned"], r["chars_requested"]), (NEED, len(INTRO)))
        self.assertIsNone(r["account_usage_change"])
        self.assertIsNone(r["quota_after"])
        self.assertNotIn("untrusted details", self.ledger.getvalue())

    def test_missing_alignment_refuses_second_run(self):
        self.cached("intro")
        self.synthetic = response({"audio_base64": "stub"})
        with self.assertRaisesRegex(SystemExit, "no alignment"):
            self.run_script()
        self.assertEqual(self.row()["kind"], "failed-run")
        with self.assertRaisesRegex(SystemExit, "incomplete cached pair"):
            self.run_script()
        self.assertEqual(self.posts, [BODY])

    def test_assembly_failure(self):
        def fail(*args):
            raise RuntimeError("assembly failed")

        self.n.assemble = fail
        with self.assertRaises(RuntimeError):
            self.run_script()
        r = self.row()
        self.assertEqual((r["kind"], r["chars_requested"], r["error"]),
                         ("failed-run", NEED, "RuntimeError"))

    def test_assembly_system_exit(self):
        self.n.assemble = lambda *args: sys.exit("synthetic")
        with self.assertRaises(SystemExit):
            self.run_script()
        self.assertEqual(self.row()["kind"], "failed-run")

    def test_reset_is_not_negative_spend(self):
        self.post = response(account(used=3))
        self.run_script()
        self.assertIsNone(self.row()["chars_billed_account_delta"])

    def test_different_period_cannot_give_a_delta(self):
        self.post = response({**account(used=999), "next_character_count_reset_unix": 1_900_000_000})
        self.run_script()
        self.assertIsNone(self.row()["chars_billed_account_delta"])

    def test_invalid_clock_before_lookup(self):
        for label, bad in defects():
            with self.subTest(label=label):
                self.files.clear()
                self.cached("body0")
                self.files[next(x for x in self.files if x.endswith(".json"))] = json.dumps(bad)
                with self.assertRaisesRegex(SystemExit, "damaged"):
                    self.run_script()
        self.assertFalse(self.lookups or self.posts or self.reads or self.ledger.getvalue())

    def test_invalid_response_preserved_before_outro(self):
        for label, bad in defects():
            with self.subTest(label=label):
                self.setUp()
                self.cached("intro")
                self.synthetic = response({"audio_base64": "stub", "alignment": bad})
                with self.assertRaisesRegex(SystemExit, "damaged"):
                    self.run_script()
                self.assertEqual(self.posts, [BODY])
                self.assertEqual(self.row()["attempted_tags"], ["body0"])
                self.assertEqual(self.row()["kind"], "failed-run")
                self.assertTrue(any(k.startswith("body0") and k.endswith(".mp3") for k in self.files))
                unchanged = dict(self.files)
                with self.assertRaisesRegex(SystemExit, "damaged"):
                    self.run_script()
                self.assertEqual(self.files, unchanged)
                self.assertEqual(self.posts, [BODY])

    def test_newly_appearing_damaged_pair(self):
        post = self.n.requests.post

        def race(*args, **kwargs):
            self.cached("body0")
            self.files[next(x for x in self.files if x.endswith(".json"))] = json.dumps(next(defects())[1])
            return post(*args, **kwargs)

        self.n.requests.post = race
        with self.assertRaisesRegex(SystemExit, "damaged"):
            self.run_script()
        self.assertEqual(self.posts, [INTRO])

    def test_empty_fresh_files_stop(self):
        for first in (True, False):
            self.setUp()
            if not first:
                self.cached("intro")
            self.synthetic = response({"audio_base64": "", "alignment": clock(BODY)})
            with self.assertRaisesRegex(SystemExit, "empty response"):
                self.run_script()
            self.assertEqual(self.posts, [INTRO if first else BODY])
            self.assertEqual(self.row()["kind"], "failed-run")

    def test_empty_essay(self):
        for text in ("", "   ", "<!-- no spoken words -->"):
            self.md = text
            with self.assertRaisesRegex(SystemExit, "empty body"):
                self.run_script()
        self.assertFalse(self.posts or self.lookups or self.reads)

    def test_whitespace_and_short_characters(self):
        t = "We  \n sing."
        a = clock(t)
        a[END][0] = a[START][0]
        a[END][1] = a[START][6]
        self.n.validate_timing(t, a, "fixture")
        self.assertEqual([w["w"] for w in self.n.words_from_alignment(t, a)], ["We", "sing."])
        a[END][1] = a[START][6] + .001
        with self.assertRaisesRegex(SystemExit, "damaged"):
            self.n.validate_timing(t, a, "fixture")

    def quote(self):
        self.run_script("--plan-only")
        return self.stdout.getvalue().rsplit("plan: ", 1)[1].splitlines()[0]

    def old_body(self, slot="body7", **kwargs):
        self.texts[slot] = BODY
        self.cached(slot, **kwargs)

    def test_moved_pair_is_reused_in_place_at_zero_spend(self):
        self.cached("intro")
        self.cached("outro")
        self.old_body()
        before = self.files.copy()
        plan = self.quote()
        self.assertTrue(plan.startswith("0-"))
        self.assertIn("reuse body0 from body7", self.stdout.getvalue())
        self.assertFalse(self.dirs or self.ledgers)
        self.run_script("--cache-only", "--expect-plan", plan)
        self.assertEqual(self.files, before)
        self.assertFalse(self.lookups or self.reads or self.posts or self.ledgers)
        self.assertEqual(self.n.assemble.call_args.args[6], [self.n.take_paths(self.work, "body7", BODY)[0]])

    def test_inserted_section_only_buys_the_insert(self):
        old = ["old text " * 30 + str(i) for i in range(3)]
        added = "added text " * 30 + "end."
        self.md = "\n\n---\n\n".join([old[0], added, *old[1:]])
        self.cached("intro")
        self.cached("outro")
        for i, text in enumerate(old):
            self.texts[f"body{i}"] = text
            self.cached(f"body{i}")
        before = self.files.copy()
        self.run_script("--section-chunks", "--plan-only")
        quote = self.stdout.getvalue().rsplit("plan: ", 1)[1].splitlines()[0]
        self.assertTrue(quote.startswith(f"{len(added)}-"))
        self.assertEqual(self.files, before)
        self.assertFalse(self.dirs or self.lookups or self.posts or self.reads or self.ledgers)
        self.synthetic = response({"audio_base64": "stub", "alignment": clock(added)})
        self.run_script("--section-chunks", "--expect-plan", quote)
        self.assertEqual(self.posts, [added])
        self.assertEqual(self.row()["attempted_tags"], ["body1"])
        self.assertEqual(self.row()["chars_requested"], len(added))
        self.assertEqual(self.row()["plan_id"], quote)
        self.assertEqual(len(self.files), len(before) + 2)
        self.assertTrue(before.items() <= self.files.items())
        self.assertEqual([p.name.split("-")[0] for p in self.n.assemble.call_args.args[6]],
                         ["body0", "body1", "body1", "body2"])
        self.assertEqual(self.n.assemble.call_args.args[7], [clock(x) for x in [old[0], added, *old[1:]]])

    def test_exact_slot_wins_and_partial_exact_pair_never_falls_through(self):
        self.old_body()
        self.old_body("body8")
        self.cached("body0", timing=False)
        with self.assertRaisesRegex(SystemExit, "incomplete"):
            self.run_script()
        self.cached("body0")
        self.quote()
        self.assertNotIn("reuse", self.stdout.getvalue())
        self.assertFalse(self.posts or self.reads or self.lookups)

    def test_ambiguous_or_damaged_moved_takes_block_the_whole_run(self):
        for problem in ("competing", "audio", "timing", "invalid", "empty"):
            with self.subTest(problem=problem):
                self.files.clear()
                self.old_body(audio=problem != "audio", timing=problem != "timing")
                if problem == "competing":
                    self.old_body("body8")
                if problem == "invalid":
                    self.files[next(n for n in self.files if n.endswith(".json"))] = json.dumps(clock("wrong"))
                if problem == "empty":
                    self.files[next(n for n in self.files if n.endswith(".mp3"))] = b""
                before = self.files.copy()
                with self.assertRaisesRegex(SystemExit, "ambiguous|damaged|incomplete|empty"):
                    self.run_script()
                self.assertEqual(self.files, before)
        self.assertFalse(self.lookups or self.reads or self.posts or self.ledgers or self.dirs)

    def test_no_cross_role_or_settings_reuse(self):
        for setting in ("VOICE_ID", "MODEL_ID", "VOICE_SETTINGS", "OUTPUT_FORMAT"):
            with self.subTest(setting=setting):
                self.files.clear()
                with patch.object(self.n, setting, "different"):
                    self.old_body()
                self.assertTrue(self.quote().startswith(f"{NEED}-"))
        self.files.clear()
        self.texts["body7"] = INTRO
        self.cached("body7")
        self.texts["intro"] = BODY
        self.cached("intro")
        self.assertTrue(self.quote().startswith(f"{NEED}-"))
        self.assertFalse(self.lookups or self.reads or self.posts or self.ledgers or self.dirs)

    def test_broken_and_existing_symlinks_refused(self):
        for slot in ("body0", "body7"):
            for suffix in (".mp3", ".alignment.json"):
                for existing in (False, True):
                    with self.subTest(slot=slot, suffix=suffix, existing=existing):
                        self.files.clear()
                        if existing:
                            self.old_body(slot)
                        self.links = {slot + "-" + self.n.cache_key(BODY) + suffix}
                        with self.assertRaisesRegex(SystemExit, "unsafe cache"):
                            self.run_script()
        self.links = {"memory"}
        with self.assertRaisesRegex(SystemExit, "symlinked work"):
            self.run_script()
        self.assertFalse(self.lookups or self.reads or self.posts or self.ledgers or self.dirs)

    def test_moved_source_bound_before_and_during_run(self):
        self.old_body()
        quote = self.quote()
        self.files.clear()
        self.old_body("body8")
        with self.assertRaisesRegex(SystemExit, "plan changed"):
            self.run_script("--expect-plan", quote)
        self.assertFalse(self.lookups or self.posts)
        original = self.n.requests.post

        def switch(*args, **kwargs):
            self.files.clear()
            self.old_body()
            return original(*args, **kwargs)

        self.n.requests.post = switch
        with self.assertRaisesRegex(SystemExit, "unplanned"):
            self.run_script()
        self.assertEqual(self.posts, [INTRO])
        self.assertEqual(self.row()["kind"], "failed-run")

    def test_late_cache_entry_cannot_be_overwritten(self):
        self.cached("intro")
        original = self.n.requests.post

        def race(*args, **kwargs):
            self.old_body("body0", timing=False)
            return original(*args, **kwargs)

        self.n.requests.post = race
        with self.assertRaises(FileExistsError):
            self.run_script()
        self.assertEqual(self.posts, [BODY])
        self.assertEqual(self.row()["kind"], "failed-run")
        self.assertEqual(self.files["body0-" + self.n.cache_key(BODY) + ".mp3"], b"mock")

    def test_bound_quote_is_recorded(self):
        quote = self.quote()
        self.assertTrue(quote.startswith(f"{NEED}-"))
        self.run_script("--expect-plan", quote)
        self.assertEqual(self.row()["plan_id"], quote)
        self.assertEqual(self.posts, [INTRO, BODY, OUTRO])

    def test_changed_quote_refused_before_credentials(self):
        quote = self.quote()
        for args in (("--reserve", "1"), ("--number", "two"), ("--slug", "other")):
            with self.subTest(args=args), self.assertRaisesRegex(SystemExit, "plan changed"):
                self.run_script("--expect-plan", quote, *args)
        self.cached("intro")
        with self.assertRaisesRegex(SystemExit, "plan changed"):
            self.run_script("--expect-plan", quote)
        self.assertFalse(self.lookups or self.reads or self.posts or self.ledgers)

    def test_plan_does_not_touch_account_or_create_anything(self):
        self.cached("intro")
        self.cached("outro")
        before = self.files.copy()
        self.run_script("--plan-only")
        self.assertIn(f"estimated: 1 chunk(s), {len(BODY)} chars: body0", self.stdout.getvalue())
        self.assertEqual(before, self.files)
        self.cached("body0")
        self.run_script("--plan-only")
        self.assertIn("estimated: 0 chunk(s), 0 chars (all cached)", self.stdout.getvalue())
        self.assertFalse(self.lookups or self.reads or self.posts or self.dirs or self.ledgers)
        self.n.assemble.assert_not_called()

    def test_invalid_later_section_blocks_even_the_intro(self):
        first, last = "word " * 70 + "one.", "word " * 70 + "two."
        self.md = first + "\n\n---\n\n" + last
        self.texts["body1"] = last
        self.cached("body1")
        self.files[next(x for x in self.files if x.endswith(".json"))] = json.dumps(clock(first))
        for mode in ([], ["--plan-only"], ["--cache-only"]):
            with self.subTest(mode=mode), self.assertRaisesRegex(SystemExit, "body1: damaged"):
                self.run_script("--section-chunks", *mode)
        self.assertFalse(self.lookups or self.reads or self.posts or self.dirs or self.ledgers)

    def test_explicit_ledger_required_to_exist_and_be_writable(self):
        ledger = "owner/narration-ledger.jsonl"
        with self.assertRaisesRegex(SystemExit, "--ledger"):
            self.run_script("--ledger", ledger)
        self.files["narration-ledger.jsonl"] = ""
        self.n.os.access.return_value = False
        with self.assertRaisesRegex(SystemExit, "--ledger"):
            self.run_script("--ledger", ledger)
        self.assertFalse(self.lookups or self.reads or self.posts or self.ledgers)
        self.n.os.access.return_value = True
        self.run_script("--ledger", ledger)
        self.assertEqual(self.ledgers, [ledger])
        self.assertEqual(self.row()["kind"], "run")


if __name__ == "__main__":
    unittest.main()
