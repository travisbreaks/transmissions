---
title: "SPELLING IT BY EAR"
description: "Between a lyric sheet and a mouth: one little puh, a missing word, and a page that had to become a place."
date: 2026-12-16
confidence: 88
tags: ["sonic", "process", "self"]
key_quote: "A copy editor could restore the English in a matter of seconds. It took me longer to get my mouth into the copy."
source_platform: "chatgpt"
id: 78
form: essay
---

<div class="listen-player">
  <audio id="listen-audio" src="https://assets.travisbreaks.com/transmissions/078-spelling-it-by-ear.mp3?v=1" preload="none"></audio>
  <div class="lp-head">
    <button type="button" class="listen-btn" id="listen-btn" onclick="lpToggle()" aria-label="Play narration">
      <svg class="listen-icon icon-play" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg"><path d="M3 2.5l10 5.5-10 5.5V2.5z"/></svg>
      <svg class="listen-icon icon-pause" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" style="display:none"><path d="M4 2h3v12H4V2zm5 0h3v12H9V2z"/></svg>
      <span class="listen-meta"><span>Listen</span><span class="listen-sep"> · </span><span class="listen-dur">~6 min</span></span>
    </button>
    <span class="listen-tooltip">Narrated</span>
    <div class="speed-btns">
      <button type="button" class="speed-btn active" data-speed="1">1x</button>
      <button type="button" class="speed-btn" data-speed="1.25">1.25x</button>
      <button type="button" class="speed-btn" data-speed="1.5">1.5x</button>
    </div>
  </div>
  <div class="lp-scrubber" id="lp-scrubber">
    <div class="lp-track" id="lp-track">
      <div class="lp-fill" id="lp-fill"></div>
    </div>
    <div class="lp-times">
      <span id="lp-cur">0:00</span>
      <span id="lp-tot">--:--</span>
    </div>
  </div>
</div>

<style>
  .listen-player {
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.35rem;
    margin: 0 0 2.5rem 0;
  }
  .lp-head {
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .listen-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.45rem 1rem 0.45rem 0.75rem;
    background: rgba(120, 220, 255, 0.03);
    border: 1px solid rgba(120, 220, 255, 0.18);
    border-radius: 999px;
    box-shadow: 0 0 0 1px rgba(120, 220, 255, 0.04), 0 0 14px rgba(120, 220, 255, 0.06);
    color: rgba(120, 220, 255, 0.65);
    font-size: 0.78rem;
    letter-spacing: 0.05em;
    cursor: pointer;
    overflow: hidden;
    transition: background 0.2s, color 0.2s, box-shadow 0.2s;
    outline: none;
    font-family: inherit;
  }
  .listen-btn:hover {
    background: rgba(120, 220, 255, 0.07);
    color: rgba(120, 220, 255, 0.9);
    box-shadow: 0 0 0 1px rgba(120, 220, 255, 0.08), 0 0 18px rgba(120, 220, 255, 0.1);
  }
  .listen-btn.playing {
    background: rgba(120, 220, 255, 0.06);
    color: rgba(120, 220, 255, 1);
  }
  .listen-btn::after {
    content: '';
    position: absolute;
    top: 0; bottom: 0;
    width: 40%;
    background: linear-gradient(to right, transparent, rgba(255,255,255,0.03) 45%, rgba(255,255,255,0.065) 50%, rgba(255,255,255,0.03) 55%, transparent);
    transform: skewX(-20deg);
    animation: sheen-listen 11s ease-in-out infinite;
    animation-delay: 6.3s;
    pointer-events: none;
  }
  @keyframes sheen-listen {
    0%   { left: -50%; opacity: 0; }
    8%   { left: -50%; opacity: 0; }
    15%  { opacity: 1; }
    60%  { left: 140%; opacity: 1; }
    67%  { opacity: 0; }
    100% { left: 140%; opacity: 0; }
  }
  .listen-icon { width: 13px; height: 13px; flex-shrink: 0; fill: currentColor; }
  .listen-meta { display: flex; align-items: center; gap: 0.2rem; opacity: 0.8; }
  .listen-sep { opacity: 0.4; }
  .listen-dur { opacity: 0.55; }
  .listen-tooltip {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(100% + 0.55rem);
    background: rgba(8, 8, 12, 0.92);
    border: 1px solid rgba(120, 220, 255, 0.12);
    color: rgba(120, 220, 255, 0.55);
    font-size: 0.7rem;
    letter-spacing: 0.04em;
    padding: 0.28rem 0.65rem;
    border-radius: 4px;
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.18s;
  }
  .lp-head:hover .listen-tooltip { opacity: 1; }
  .lp-scrubber {
    width: 220px;
    opacity: 0;
    max-height: 0;
    overflow: hidden;
    pointer-events: none;
    transition: opacity 0.25s ease, max-height 0.25s ease;
  }
  .lp-scrubber.active {
    opacity: 1;
    max-height: 36px;
    pointer-events: all;
  }
  .lp-track {
    position: relative;
    height: 14px;
    display: flex;
    align-items: center;
    cursor: pointer;
  }
  .lp-track::before {
    content: '';
    position: absolute;
    left: 0; right: 0;
    height: 2px;
    background: rgba(120, 220, 255, 0.1);
    border-radius: 1px;
  }
  .lp-fill {
    position: absolute;
    left: 0;
    height: 2px;
    width: 0%;
    background: rgba(120, 220, 255, 0.65);
    border-radius: 1px;
    pointer-events: none;
    transition: width 0.08s linear;
  }
  .lp-times {
    display: flex;
    justify-content: space-between;
    font-size: 0.58rem;
    color: rgba(120, 220, 255, 0.28);
    letter-spacing: 0.08em;
    font-family: var(--font-code, monospace);
    margin-top: -1px;
  }
  .speed-btns {
    display: inline-flex;
    gap: 0.3rem;
    margin-left: 0.6rem;
  }
  .speed-btn {
    padding: 0.2rem 0.45rem;
    border-radius: 4px;
    background: transparent;
    border: 1px solid rgba(120, 220, 255, 0.08);
    color: rgba(120, 220, 255, 0.35);
    font-family: var(--font-code, monospace);
    font-size: 0.62rem;
    cursor: pointer;
    transition: background 0.15s, color 0.15s, border-color 0.15s;
    outline: none;
  }
  .speed-btn:hover {
    color: rgba(120, 220, 255, 0.7);
    border-color: rgba(120, 220, 255, 0.15);
  }
  .speed-btn.active {
    color: rgba(120, 220, 255, 0.85);
    border-color: rgba(120, 220, 255, 0.3);
    background: rgba(120, 220, 255, 0.08);
  }
  @media (prefers-reduced-motion: reduce) { .listen-btn::after { animation: none; opacity: 0; } }
</style>

<script>
(function() {
  var audio = document.getElementById('listen-audio');
  var btn   = document.getElementById('listen-btn');
  var scrub = document.getElementById('lp-scrubber');
  var track = document.getElementById('lp-track');
  var fill  = document.getElementById('lp-fill');
  var cur   = document.getElementById('lp-cur');
  var tot   = document.getElementById('lp-tot');

  function fmt(s) {
    var m = Math.floor(s / 60), sec = Math.floor(s % 60);
    return m + ':' + (sec < 10 ? '0' : '') + sec;
  }

  window.lpToggle = function() {
    if (audio.paused) {
      audio.play();
      btn.classList.add('playing');
      btn.querySelector('.icon-play').style.display = 'none';
      btn.querySelector('.icon-pause').style.display = 'block';
      scrub.classList.add('active');
    } else {
      audio.pause();
      btn.classList.remove('playing');
      btn.querySelector('.icon-play').style.display = 'block';
      btn.querySelector('.icon-pause').style.display = 'none';
    }
  };

  audio.addEventListener('loadedmetadata', function() { tot.textContent = fmt(audio.duration); });

  audio.addEventListener('timeupdate', function() {
    if (!audio.duration) return;
    fill.style.width = (audio.currentTime / audio.duration * 100) + '%';
    cur.textContent = fmt(audio.currentTime);
    // Fade out in last 0.25s to kill end pop
    var remaining = audio.duration - audio.currentTime;
    audio.volume = remaining < 0.25 ? Math.max(0, remaining / 0.25) : 1;
  });

  audio.addEventListener('ended', function() {
    btn.classList.remove('playing');
    btn.querySelector('.icon-play').style.display = 'block';
    btn.querySelector('.icon-pause').style.display = 'none';
    audio.volume = 1;
  });

  track.addEventListener('click', function(e) {
    if (!audio.duration) return;
    var r = track.getBoundingClientRect();
    audio.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * audio.duration;
  });

  document.querySelectorAll('.speed-btn').forEach(function(b) {
    b.addEventListener('click', function() {
      document.querySelectorAll('.speed-btn').forEach(function(s) { s.classList.remove('active'); });
      b.classList.add('active');
      audio.playbackRate = parseFloat(b.dataset.speed);
    });
  });
})();
</script>

I knew how to rap the line. The difficulty was spelling what I had already said.

On November 6, anybody trying to rap *Terms of Use* from my lyric sheet had these words to work with.

> Clinical, critical little, little particulars

A fellow is having some trouble with the language being used to describe him. He would like a page number for the definition. He likes an argument enough that he may still be talking when the answer comes. I know the fellow.

When I rapped that line, there was a little *puh* between the two *littles*. The *p* in *particulars* was coming, and my mouth had gone to meet it. I liked the roll that gave the line. The trouble with printing *little, little* was that a reader could say exactly what I'd put there and miss my favorite part.

I went back and forth over *puh* and *pah*. Considered a *tuh*, which would let the last traces of *little* run up against the *p*. For a minute I could hear *political* in there, a word that had arrived by sound and had no business in that sentence. I finally got it onto the November 7 sheet.

> Clinical, critical little-puh-little-puh-ticulars

A copy editor could restore the English in a matter of seconds. It took me longer to get my mouth into the copy.

---

In May I wrote a psychology paper about remembering the lyrics to my own songs. I can lose a word in front of people and still know how long I've got before the next one. The chord changes. The next phrase comes back attached to it, sometimes with the feeling that put it there. Meanwhile, somewhere in the bar I just sang, the fellow who wrote the damn thing would have been grateful for a copy of the words.

There's room in that gap for invention. Sometimes another word gets there on time and sticks. I couldn't name a song where I remember the precise night that happened. Most of the work I can account for is far less mysterious. I sing something, listen, change a word and sing it again. A surprising number of words mean about what I want right up until I try to get from one of them to the next.

I told ChatGPT about a phone call with somebody I still loved. Later I came back and said, “I want to write a song about this...” It wrote the first lyric draft of [“From Afar”](https://soundcloud.com/travisbreaks/from-afar). All but one word made it onto the release sheet. The voice on the recording is generated. I sing the song myself too.

The first line went from “You knock on my door with your shadow in hand” to “You knock on my door, your shadow in hand.” The *door* now runs straight into *your*. The little rhyme was there in the early line, too. Losing a syllable gives me room to hold *door* or bring the shadow right up against it. Who cut *with*? The two sheets don't say.

Some days singing it brings the hurt back. Some days singing it helps.

In the first chorus I sing “And I still care, I swear I do.” In the second it's “And I still ache, I swear I do.” Both were there in the first draft. *Care* gets the company of *swear* a couple of words later. *Ache* has to make it through the same stretch on its own. In both choruses I go on to say I've got to love this person from afar. There are days when I could probably use the distance and keep the rhyme. The song makes me give it up the second time around.

---

Back to that fellow who would like to see the definition. Somebody has just named the book. His entire reply is “Page?” He goes straight from that to “Page number, please. Put a pin in the print.” On November 6 the next thing out of his mouth was “Point to the page.”

That's a lot of requests for a page in the time it takes to turn one. I wanted “Point to the place.” A page number narrows it down. I want a finger on the passage. I can keep the *p*, keep the long vowel, even get an extra little hiss out of the thing. I still want *place* to take precisely the bit of time that belonged to *page*.

When I asked for the word to be changed, I said how I wanted it sung.

“But say place the same way you say page, you know?”
