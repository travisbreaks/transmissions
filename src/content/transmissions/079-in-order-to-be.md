---
title: "IN ORDER TO BE"
description: "The Riemann hypothesis, four milliseconds of delay and a question for ChatGPT. How would I recognize something no human being could ever understand?"
date: 2026-12-23
tags: ["systems", "self", "ai"]
key_quote: "I can exhaust my own comprehension in an afternoon and still have a substantial portion of the species left to consult."
source_platform: "chatgpt"
id: 79
form: essay
---

<div class="listen-player">
  <audio id="listen-audio" src="https://assets.travisbreaks.com/transmissions/079-in-order-to-be.mp3?v=1" preload="none"></audio>
  <div class="lp-head">
    <button type="button" class="listen-btn" id="listen-btn" onclick="lpToggle()" aria-label="Play narration">
      <svg class="listen-icon icon-play" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg"><path d="M3 2.5l10 5.5-10 5.5V2.5z"/></svg>
      <svg class="listen-icon icon-pause" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" style="display:none"><path d="M4 2h3v12H4V2zm5 0h3v12H9V2z"/></svg>
      <span class="listen-meta"><span>Listen</span><span class="listen-sep"> · </span><span class="listen-dur">~18 min</span></span>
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

I can tell almost to the syllable where I quit saying what I meant.

I was dictating an argument about the limits of human knowledge to ChatGPT. The machine took exception to something I said about the conditions under which a thing could exist.

“Maybe I said that. That's not what I meant.”

I did say it. My reply continues for another thousand words.

I got there by way of the prime numbers.

I kept hearing people on podcasts talk about an artificial intelligence solving the Riemann hypothesis. I was having some difficulty getting from a development in number theory to the beginning of the end. I wanted somebody to show the work.

For the benefit of the machine I supplied some mathematics of my own.

Let W be some magnificent, incalculable, fundamentally unknowable thing. Spend a few generations doing increasingly sophisticated math in the immediate vicinity of W. Along comes a robot with the solution. It solved for W using N.

Fine. What is N?

Well, N is this other magnificent, incalculable, fundamentally unknowable thing.

I had the advantage of playing both parts.

ChatGPT gave me a problem in audio production. Suppose my signal chain has at least twelve milliseconds of delay. I add a plug-in, leave everything else alone and measure no more than fifteen milliseconds altogether. Could the plug-in have added four?

No. Even at twelve, four more puts me at sixteen. I can rule out four milliseconds without knowing exactly how much latency I started with or how much the plug-in added.

ChatGPT pointed out that in the course of introducing W I had promoted *unknown* to *unknowable*.

---

The [Riemann hypothesis](https://www.claymath.org/millennium/riemann-hypothesis/) has consequences for how far the distribution of prime numbers can stray from an estimate. The proposition itself can be pictured on a piece of graph paper.

Plot the points where a particular function, the Riemann zeta function, takes the value zero. Set aside the ones at the negative even integers. Riemann proposed that every remaining point falls on the same vertical line, halfway between zero and one on the horizontal axis.

The first ten trillion of those points had been checked. One exception anywhere beyond them would have been enough to disprove it.

On November 20, 2026, Levent Alpöge released a proof he had [worked out with Claude](https://alpo.ge/remark.pdf). They wrote it in Lean, a language in which a computer can check a mathematical argument.

In addition to [checking the proof](https://leanprover-community.github.io/blog/posts/riemann-hypothesis/), people went to the trouble of checking what it proved.

Mathematicians had already gone over the definition of the Riemann hypothesis in a library of formal mathematics. The people checking the proof used two independent tools to compare that statement with the one Alpöge had proved. They matched.

I build things with these machines. I have a professional interest in how much work can be accomplished in the service of a misunderstanding.

In a piece of mathematics that depended on the Riemann hypothesis, there was an *if* that could now come out. In the account of what that meant for the rest of civilization, there were several places where I wanted it put back in.

Alpöge describes years of preparation, the direction he gave the work and the point at which Claude began to outpace him. With the formal proof finished, he had some work ahead of him understanding the argument and teaching it to other people. The [Clay Mathematics Institute](https://www.claymath.org/news/millennium-prize-problems-update/) addressed that difficulty in December.

In a [December preprint on making the proof readable](https://arxiv.org/html/2612.13303v1#S5.SS2), the authors describe having another model check their explanation against the mathematics. A step ran backwards. Terms had been dropped.

It took several rounds of corrections. On the last pass through the authors' roadmap the model found nothing it classified as *wrong*.

In the same row of the results table, alongside the zero, there is a separate count for *loose*.

A sentence could be right and still be missing a qualification a mathematician would want. If the missing words changed the claim, the sentence went in with the ones that were wrong.

---

Human beings supplied the language in which the question could be asked, built the machines, specified what would constitute an answer and devised the means of checking it. At what point in that process, ChatGPT asked, had we managed to transcend the limitations of human cognition?

ChatGPT's answer was “I don't believe we've demonstrated that we have.”

Mine was “I don't believe that we can demonstrate whether or not we have. Not at this point, not from within the system.”

What would it take for me to recognize something no human being could ever understand? I can exhaust my own comprehension in an afternoon and still have a substantial portion of the species left to consult.

Suppose the machine could put that knowledge to work. Would I have to understand what it knew to make use of what it did?

I told ChatGPT I believed there were things well beyond human comprehension. I had a favor to ask.

“The real question becomes, can you? And if you can, can you then help me understand them better?”

---

The mathematicians had gone to all that trouble over the word *every*.

Here is the sentence I wasn't sure I had said.

> Nothing exists independent of the system because it is contingent on the system in order to be measured, in order to be seen, in order to be experienced, in order to be, in order to exist.

I opened with *nothing*. Six words in, I had disposed of the question. Then came *because*, followed by my supporting evidence.

*Be measured. Be seen. Be experienced.*

Three times *be* is a helping verb. The fourth time I let it stand on its own.

I was trying to establish how much of the universe was available to an observer. Somehow I had gotten around to stipulating what was required of the universe.

I tried explaining that nothing could exist outside the system within the parameters of the system. I called it a self-fulfilling prophecy. Then I tried it again, this time talking about what could be known.

ChatGPT wrote, “I misread your point about what we can know as a claim about what exists.”

In fairness to the machine, I should probably finish quoting myself. Here is the sentence that followed *in order to exist*.

“Its existence is contingent on the system's existence.”

I have done this in print.

“Build the most sophisticated system in the world. If nobody can find it, it doesn't exist.”

Two paragraphs later, in [the same essay](https://travisbreaks.org/transmissions/052-the-infrastructure-of-being-seen/), “The repos existed but they were invisible.”

I stand by both. The universe in question was GitHub.

---

In June I changed two words in the chorus of a song and found myself responsible for the next line.

The song is called *Olam*. I had been talking to Theoria, the system I use to study scripture, about eternity. How far can a word like *forever* reach in the mouth of somebody with a life expectancy?

Tadao, my AI collaborator, drafted the first lyric from that conversation. ChatGPT put a road in the chorus and let the map do the talking.

> where the road keeps running on  
> after every map has said  
> here is where the world must end

I changed *has said* to *is dead*.

> where the road keeps running on  
> after every map is dead  
> here is where the world must end

As long as the map was alive, the end of the world was the map's opinion. Now it was mine.

Two days later, after a few listens and two more passes, I had this.

> where the road keeps running on  
> after all the map roads end  
> here is where the world must bend

On paper the distance from *end* to *bend* is a consonant. What interests me now is that I kept *end*. I moved it up a line and gave it to the roads on the map.

All that time the road kept running.

---

In the conversation about Riemann I suggested that for a discovery to matter, one of us would have to get outside the system. I also stipulated that anything either of us could discover, by virtue of our having discovered it, belonged to the system.

ChatGPT followed my argument one discovery further. The discovery itself would be my grounds for disqualifying it.

I withdraw the requirement.

In June of 2025 I had wondered aloud whether I lived in a simulation and what that would do to my sense of purpose. I was still here. For all I knew, I was here to play.

There is a question in there I still want answered. Suppose somebody outside the whole apparatus of human cognition could see its limitations as easily as I can see the limitations of a street map. How do I get the report?

In language? I know something about the difficulties there.

A demonstration would be welcome. I could observe it, measure it if possible, compare the results with something I had reason to trust, and there in the middle of the investigation, conducting it, sits the apparatus under investigation.

In [*Autumn Floods*, a story in the *Zhuangzi*](https://franksaundersjr.com/wp-content/uploads/2024/06/autumn-floods.pdf#page=2), the Yellow River has swollen to the point that a man on one bank can't tell an ox from a horse on the other. The lord of the river is delighted with himself. He travels east until he gets to the North Sea and can't see the other side.

The river got a second opinion by following its own current.

I can get a thought outside my head with a microphone. I can get it outside my memory by writing it down. I can give it to somebody with no particular investment in my being right. On a good day I can be that person, some time later.

---

In ChatGPT's reading of my argument, I had just described how to get closer to an objective truth from inside the system. How much room was there between the limits of a human mind and the limits of what exists?

“Well, narrowing, narrowing within those boundaries is literally, I think, the purposeful aspect of existence.”

I was trying to describe a narrow band of something between the totality of everything and the emptiness of nothing. What came out was “everything means nothing or nothing means everything.”

ChatGPT put a space in *nothing*. No thing. “No single thing means everything.”

I like what the space does. I was playing with the absolutes.

If *everything* means *nothing*, then *nothing* means *everything*. A hell of a lot of responsibility for nothing.

I could be happy for a week and still have a favorite afternoon.

Take the gradient out of that week. Make every minute of it equally, exquisitely, unremittingly perfect.

Which afternoon was I happiest?

Now suppose I rate the afternoons of the original week on a scale of one to ten. I could give all seven of them a ten and still want Tuesday back.

---

About those four milliseconds.

Start with twelve. Put the plug-in in the chain and bypass another processor that was costing me one millisecond. Now the plug-in can add four and the total is fifteen.

The four words that prohibit me from doing that are up near the beginning of this essay.

*Leave everything else alone.*

That wording is mine here. In the original conversation the machine was more economical.

It used the same W twice.

W was at least twelve. W plus N was at most fifteen. To get four for N, I had to substitute a different signal chain for the one I measured the first time.

My objection to higher mathematics had been the audacity of assigning a single letter to a thing no one could adequately describe.

I couldn't get the word *system* to hold still for the length of a sentence. Somewhere between *be experienced* and *be*, I went from the means by which I know the world to the world.

I know something about what I need in order to see the road. I am less clear on what the road needs from me in order to be.

A competent editor could clean up the definition of W, cut most of the circling, repair the sentence about the observer and make a persuasive case that I knew what I meant all along.

I asked for the entire conversation.

Word for word.
