"""Write the eight editable Hyperframes scenes. No rendering dependencies required."""
from pathlib import Path
import html
import json

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'composition'
SCENES = [('delegation', 0, 4), ('scroll', 4, 5), ('waiting', 9, 5), ('reveal', 14, 4),
          ('permission', 18, 6), ('freedom', 24, 5), ('benefits', 29, 6.5), ('outro', 35.5, 4)]

HAND = '<path d="M125 500 72 267Q48 206 74 167L130 82Q141 64 155 76L138 135 185 60Q201 41 213 62L178 146 225 81Q241 65 251 84L219 164 257 125Q278 113 282 135L261 224 310 203Q342 197 345 221L308 304 336 500Z"/>'
CAT = '<svg viewBox="0 0 260 280" class="feed-art"><circle cx="130" cy="155" r="110" fill="#f1dbc4"/><path d="M54 119 45 43 106 79Q130 69 154 79L214 43 205 120Q231 205 130 223 30 205 54 119Z" fill="#b96a38"/><path d="m58 67 28 21-24 13m134-34-27 21 24 13" fill="#e5a47b"/><ellipse cx="94" cy="140" rx="8" ry="14" fill="#282127"/><ellipse cx="167" cy="140" rx="8" ry="14" fill="#282127"/><path d="m120 166 20 0-10 12Z" fill="#e9beab"/><path d="M130 178q-8 17-23 5m23-5q8 17 23 5" fill="none" stroke="#442c28" stroke-width="4"/><path d="m68 167-36-8m35 20-40 3m167-15 36-8m-35 20 40 3" stroke="#704733" stroke-width="3"/></svg>'
ROCK = '<svg viewBox="0 0 260 280" class="feed-art"><circle cx="130" cy="150" r="110" fill="#dde4d1"/><path d="m40 211 35-111 92-32 53 91-21 70Z" fill="#7b8b85"/><path d="m75 100 49 76 43-108m-43 108 75 53" fill="none" stroke="#9bada3" stroke-width="5"/><circle cx="115" cy="154" r="7" fill="#20272a"/><circle cx="154" cy="148" r="7" fill="#20272a"/><path d="M120 182q17 12 31-3" fill="none" stroke="#20272a" stroke-width="4"/></svg>'
DUCK = '<svg viewBox="0 0 260 280" class="feed-art"><circle cx="130" cy="150" r="110" fill="#dbd6e9"/><ellipse cx="133" cy="184" rx="80" ry="51" fill="#e6c263"/><circle cx="105" cy="114" r="46" fill="#e6c263"/><path d="m66 115-43 18 45 9" fill="#ad673f"/><circle cx="91" cy="105" r="6" fill="#29272d"/><path d="M135 183q34 31 59-2" stroke="#b79743" stroke-width="7" fill="none"/></svg>'

def room():
    return '<div class="room" data-layout-ignore></div><div class="lamp" data-layout-ignore></div><div class="desk" data-layout-ignore></div><div class="plant" data-layout-ignore></div>'

def laptop(prefix, body):
    return f'<div class="laptop" id="{prefix}-laptop"><div class="screen"><div class="terminal-bar"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>claude-code — terminal</div><div class="terminal-copy">{body}</div></div><div class="keyboard" data-layout-ignore><div class="keys"></div><div class="trackpad"></div></div></div>'

def phone(prefix, content=''):
    thumb = '<div class="thumb" id="s-thumb" data-layout-ignore></div>' if prefix == 's' else ''
    return f'<div class="phone-rig" id="{prefix}-phone"><svg viewBox="0 0 400 500" class="phone-grip" data-layout-ignore>{HAND}</svg><div class="phone"><div class="phone-screen"><div class="phone-wallpaper" data-layout-ignore></div><div class="phone-meta" data-layout-ignore><span>14:02</span><span>5G</span></div><div class="island" data-layout-ignore></div>{content}<div class="phone-home" data-layout-ignore></div></div></div>{thumb}</div>'

def hands(prefix):
    return f'<div class="hands" data-layout-ignore><svg id="{prefix}-left" viewBox="0 0 400 500" class="hand left">{HAND}</svg><svg id="{prefix}-right" viewBox="0 0 400 500" class="hand right">{HAND}</svg></div>'

def notification(prefix, kind, body):
    return f'<div class="lock-date" data-layout-ignore>Tuesday, today</div><div class="lock-clock">14:02</div><div class="notification {kind}" id="{prefix}-notification"><div class="notification-top"><span><i class="app"></i>ntfy</span><span>now</span></div><strong>Claude Code</strong><p>{body}</p></div>'

def scene(name, body, motion):
    if name == 'reveal':
        energy = json.loads((OUT/'assets/audio/music-energy.json').read_text())
        for frame in energy['frames'][420:540:6]:
            motion += f"\ntl.to('#r-orbit',{{'--audio-glow':{12 + frame['rms']*12:.3f},duration:0.2,ease:'none'}},{frame['time']-14:.3f});"
    duration = next(d for n, _, d in SCENES if n == name)
    content = f'''<template>
<style>#root{{position:absolute;inset:0;width:1920px;height:1080px;overflow:hidden}}</style>
<div id="root" data-composition-id="{name}" data-width="1920" data-height="1080"><div class="world" id="{name}-world">{body}</div></div>
<script>
{{
const tl = gsap.timeline({{paused:true}});
{motion}
window.__timelines['{name}'] = tl;
}}
</script>
</template>
'''
    (OUT / 'compositions' / f'{name}.html').write_text(content, encoding='utf-8')

def blink(selector, start, duration):
    return f"tl.to('{selector}',{{opacity:0.15,duration:0.35,repeat:{int(duration/0.35)},yoyo:true,ease:'steps(1)'}},{start});"

def build():
    (OUT / 'compositions').mkdir(exist_ok=True)
    prompt = 'Fix the bug and run the tests.'
    scene('delegation', room() + laptop('d', f'<p class="dim">Claude Code</p><div class="line"><span class="green">❯</span><span class="typed" id="d-typed" style="--type-length:30">{prompt}</span><span class="caret" id="d-caret"></span></div><p class="dim" id="d-running">Inspecting the bug. Running tests…</p>') + hands('d') + phone('d', '<div class="lock-date" data-layout-ignore>Tuesday, today</div><div class="lock-clock">14:02</div>') + '<div class="shot-label">THE WAITING GAME</div>', """
tl.fromTo('#d-typed',{'--type-progress':0},{'--type-progress':1,duration:1.4,ease:'steps(30)'},0.2);
tl.fromTo('#d-running',{opacity:0},{opacity:1,duration:0.25},1.8);
tl.to('#d-left',{y:8,duration:0.08,repeat:13,yoyo:true},0.2);
tl.to('#d-right',{y:12,duration:0.11,repeat:9,yoyo:true},0.3);
tl.to('#d-right',{x:300,y:140,rotation:18,duration:0.6,ease:'power2.inOut'},2);
tl.to('#d-phone',{x:-180,y:-120,rotation:-9,duration:0.8,ease:'power3.inOut'},2.8);
tl.to('#delegation-world',{scale:0.96,y:18,duration:0.7,ease:'power2.inOut'},2.9);
""" + blink('#d-caret', 0, 3.5))

    cards = ''.join(f'<div class="feed-card">{art}<div class="feed-caption" data-layout-ignore>{text}</div><div class="feed-nav" data-layout-ignore><span>♡</span><span>↗</span><span>•••</span></div></div>' for art, text in [(CAT,'A cat. Doing absolutely nothing.'),(ROCK,'This rock has a morning routine.'),(DUCK,'The algorithm knows you.'),(CAT,'The same cat. New angle.'),(ROCK,'Part 47 of a very small rock.'),(DUCK,'One more. Obviously.')])
    scene('scroll', room() + laptop('s','<p class="dim">Inspecting the bug…</p><div class="waiting-box" id="s-wait"><p>Allow this command? [y/n]</p><p class="quiet">Waiting for approval…</p></div>') + phone('s',f'<div class="feed"><div class="feed-track" id="s-feed">{cards}</div></div>') + '<div class="side-copy"><h1>Just one<br>scroll.</h1><p>A well-earned break.<br>What could possibly happen?</p></div><div class="clock" id="s-clock-a">14:02</div><div class="clock" id="s-clock-b">14:11</div><div class="clock-label">NINE MINUTES LATER</div>', """
tl.set('#s-laptop',{x:350,y:80,scale:0.65,opacity:0.3});
tl.fromTo('#s-phone',{x:-180,y:-120,rotation:-9},{x:-230,y:-350,scale:1.2,rotation:-3,duration:0.7,ease:'power3.out'},0);
tl.fromTo('#s-wait',{opacity:0},{opacity:1,duration:0.2},1.2);
tl.to('#s-thumb',{y:-115,rotation:-15,duration:0.25,repeat:1,yoyo:true},0.75);
tl.to('#s-thumb',{y:-115,rotation:-15,duration:0.2,repeat:1,yoyo:true},1.85);
tl.to('#s-thumb',{y:-115,rotation:-15,duration:0.17,repeat:1,yoyo:true},2.75);
tl.to('#s-thumb',{y:-115,rotation:-15,duration:0.15,repeat:1,yoyo:true},3.45);
tl.to('#s-thumb',{y:-115,rotation:-15,duration:0.13,repeat:1,yoyo:true},4.1);
tl.to('#s-feed',{y:-510,duration:0.5,ease:'power3.inOut'},0.8);
tl.to('#s-feed',{y:-1020,duration:0.4,ease:'power3.inOut'},1.9);
tl.to('#s-feed',{y:-1530,duration:0.3,ease:'power3.inOut'},2.8);
tl.to('#s-feed',{y:-2040,duration:0.25,ease:'power3.inOut'},3.5);
tl.to('#s-feed',{y:-2550,duration:0.22,ease:'power3.inOut'},4.15);
tl.fromTo('#s-clock-b',{opacity:0},{opacity:1,duration:0.12},2.4);
tl.to('#s-clock-a',{opacity:0,duration:0.12},2.4);
tl.to('#scroll-world',{backgroundColor:'#09090b',duration:4},0);
tl.to('#s-phone',{x:230,y:100,rotation:15,duration:0.35,ease:'power3.in'},4.65);
""")

    scene('waiting',room() + laptop('w','<p class="dim">❯ Fix the bug and run the tests.</p><div class="waiting-box"><p>Allow this command? [y/n]<span class="caret" id="w-caret"></span></p><p class="quiet">Waiting for approval...</p></div><p class="quiet" style="margin-top:22px">Tests run: 0 <span class="dim">·</span> Still needs you.</p>') + '<div class="shot-label">THE AGENT HAS A QUESTION.</div><h1 class="shot-head">It can wait all day.</h1><div class="time-wasted">09:00 elapsed<br><span>00:00 progress while waiting</span></div>', """
tl.set('#w-laptop',{x:-12,y:90,scale:1.05,rotationX:0,rotationY:0});
tl.fromTo('#waiting-world',{scale:0.9},{scale:1,duration:0.65,ease:'power3.out'},0);
tl.to('#w-laptop',{scale:1.11,y:73,duration:0.65,ease:'power2.inOut'},1.8);
tl.to('#w-caret',{backgroundColor:'#22c55e',duration:0.15},4.6);
tl.to('#waiting-world',{scale:1.18,x:-90,y:-40,duration:0.35,ease:'power3.in'},4.65);
""" + blink('#w-caret', 0.1, 4.3))

    scene('reveal','<div class="product-ground" data-layout-ignore></div><div class="orbit" id="r-orbit" data-layout-ignore></div><div class="pulse" id="r-pulse" data-layout-ignore></div><div class="reveal-kicker" id="r-kicker">YOUR ATTENTION, RETURNED.</div><div class="brand reveal-brand" id="r-brand"><img src="assets/logo.svg" alt=""><span data-var-text="product">cli-ping</span></div><div class="reveal-subtitle" id="r-subtitle">Your agent works. You get on with life.</div>', """
tl.fromTo('#r-pulse',{scale:0.1,opacity:1},{scale:35,opacity:0,duration:0.8,ease:'power3.out'},0);
tl.fromTo('#r-orbit',{scale:0.25,opacity:0},{scale:1.4,opacity:0.8,duration:1.2,ease:'power3.out'},0.1);
tl.fromTo('#r-brand',{opacity:0,scale:0.86},{opacity:1,scale:1,duration:0.7,ease:'expo.out'},0.45);
tl.fromTo('#r-kicker',{opacity:0},{opacity:1,duration:0.3},0.5);
tl.fromTo('#r-subtitle',{opacity:0,y:12},{opacity:1,y:0,duration:0.5,ease:'power3.out'},1.2);
tl.to('#r-orbit',{scale:2.5,opacity:0,duration:0.7,ease:'power3.in'},3.3);
""")

    scene('permission',room() + laptop('p','<p class="green">cli-ping configured · Claude Code</p><p class="dim">❯ Fix the bug and run the tests.</p><div class="waiting-box" id="p-prompt"><p>Allow this command? [y/n] <span class="approved" id="p-answer">y</span></p><p class="quiet">Waiting for approval...</p></div><p class="approved" id="p-resume">Approved at terminal. Running tests…</p>') + phone('p',notification('p','input','Needs your input')) + '<div class="pathway" id="p-path"><div class="path-dot" id="p-dot"></div></div><div class="path-label" id="p-path-label">via ntfy</div><div class="shot-label">ATTENTION, WHEN IT MATTERS.</div><div class="approval-note" id="p-approval">Return to the terminal. Approve there.</div><div class="scene-note">SIMULATED SUPPORTED PERMISSION EVENT</div>' + hands('p'), """
tl.set('#p-laptop',{x:-205,y:65,scale:0.8,rotationY:0,rotationX:0});
tl.set('#p-phone',{x:-35,y:-305,scale:1.02,rotation:2});
tl.set('#p-left',{x:-150,y:180});tl.set('#p-right',{x:240,y:220});
tl.fromTo('#p-prompt',{opacity:0},{opacity:1,duration:0.2},0.4);
tl.fromTo('#p-path',{opacity:0},{opacity:1,duration:0.2},0.55);
tl.fromTo('#p-path-label',{opacity:0},{opacity:1,duration:0.2},0.6);
tl.fromTo('#p-dot',{x:0},{x:350,duration:0.65,ease:'power2.inOut'},0.6);
tl.to('#p-path',{opacity:0,duration:0.3},1.4);tl.to('#p-path-label',{opacity:0,duration:0.3},1.4);
tl.fromTo('#p-notification',{y:-70,opacity:0},{y:0,opacity:1,duration:0.55,ease:'power4.out'},1);
tl.to('#p-phone',{rotation:-3,duration:0.13,repeat:3,yoyo:true},1.15);
tl.fromTo('#p-approval',{opacity:0},{opacity:1,duration:0.25},2.2);
tl.to('#p-right',{x:-360,y:-20,rotation:-15,duration:0.65,ease:'power3.inOut'},3.2);
tl.fromTo('#p-answer',{opacity:0},{opacity:1,duration:0.1},4.0);
tl.fromTo('#p-resume',{opacity:0},{opacity:1,duration:0.25},4.25);
tl.to('#p-prompt',{opacity:0.4,duration:0.25},4.3);
tl.to('#p-phone',{x:250,y:-230,duration:0.6,ease:'power3.in'},5.4);
""")

    coffee = f'<div class="coffee" id="f-coffee"><svg class="coffee-hand" viewBox="0 0 400 500" data-layout-ignore>{HAND}</svg><div class="coffee-handle" data-layout-ignore></div><div class="cup" data-layout-ignore></div><div class="coffee-surface" data-layout-ignore></div><div class="latte" data-layout-ignore></div><div class="steam" id="f-steam" data-layout-ignore></div></div>'
    scene('freedom',room()+laptop('f','<p class="green">Running the test suite…</p><p class="dim">✓ Bug fixed</p><p class="green" id="f-done">✓ Tests passed. Task completed.</p>')+coffee+phone('f',notification('f','done','Task finished'))+'<div class="shot-label">GO MAKE THAT COFFEE.</div><h1 class="shot-head">You have better things to watch.</h1><div class="scene-note">SIMULATED COMPLETION EVENT · PHONE NOTIFICATIONS VIA NTFY</div>', """
tl.set('#f-laptop',{x:-70,y:20,scale:0.63,opacity:0.28,rotationY:0});
tl.set('#f-phone',{x:-135,y:-250,scale:1.07,rotation:4});
tl.fromTo('#f-coffee',{x:-180,y:280,rotation:-6},{x:0,y:0,rotation:0,duration:1.05,ease:'power3.out'},0);
tl.fromTo('#f-steam',{y:15,opacity:0},{y:-45,opacity:1,duration:1.8,ease:'power1.out'},0.6);
tl.fromTo('#f-done',{opacity:0},{opacity:1,duration:0.25},1.8);
tl.fromTo('#f-notification',{y:-70,opacity:0},{y:0,opacity:1,duration:0.55,ease:'power4.out'},2);
tl.to('#f-coffee',{y:-45,rotation:-4,duration:0.6,ease:'power2.inOut'},3.5);
tl.to('#f-coffee',{scale:3.5,x:350,y:-250,duration:0.55,ease:'power3.in'},4.45);
""")

    agents = ['Claude Code','OpenAI Codex','Gemini CLI','GitHub Copilot CLI','Cursor CLI','Qoder CLI','OpenCode','Pi Coding Agent']
    scene('benefits','<div class="product-ground" data-layout-ignore></div><div class="shot-label">LESS WATCHING. MORE LIVING.</div><div class="benefits"><div class="benefit" id="b-one"><span class="number">01</span><span><strong>Zero</strong> extra AI tokens.</span></div><div class="benefit" id="b-two"><span class="number">02</span><span><strong>Zero</strong> npm dependencies.</span></div><div class="benefit" id="b-three"><span class="number">03</span><span>Free and <strong>open source.</strong></span></div></div><div class="agent-list" id="b-agents">'+''.join(f'<span>{a}</span>' for a in agents)+'</div><div class="benefit-note">8 supported adapters. Events and live qualification vary by agent.</div>', """
tl.fromTo('#b-one',{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0 0% 0 0)',duration:0.5,ease:'power3.out'},0);
tl.fromTo('#b-two',{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0 0% 0 0)',duration:0.5,ease:'power3.out'},2.0);
tl.fromTo('#b-three',{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0 0% 0 0)',duration:0.5,ease:'power3.out'},4.0);
tl.fromTo('#b-agents span',{opacity:0},{opacity:1,duration:0.2,stagger:0.065},0.3);
""")

    scene('outro','<div class="product-ground" data-layout-ignore></div><div class="brand end-brand"><img src="assets/logo.svg" alt=""><span data-var-text="product">cli-ping</span></div><h1 class="end-head">Stop watching your terminal.<span>Let your AI agent ping you.</span></h1><div class="install-box"><span class="green">$</span><span class="typed" id="o-command" style="--type-length:12">npx cli-ping</span><span class="caret" id="o-caret"></span></div><div class="end-meta">Free · MIT licensed · Windows · macOS · Linux</div><div class="end-ring" id="o-ring" data-layout-ignore></div><div class="end-logo" data-layout-ignore></div><div class="end-url">github.com/Yash19815/cli-ping</div>', """
tl.fromTo('#o-command',{'--type-progress':0},{'--type-progress':1,duration:0.65,ease:'steps(12)'},0.1);
tl.fromTo('#o-ring',{scale:0.6,opacity:0},{scale:1,opacity:1,duration:0.75,ease:'power3.out'},0);
tl.to('#o-ring',{scale:1.5,opacity:0,duration:0.8,ease:'power2.out'},2.7);
""" + blink('#o-caret',0.8,2.7))

    hosts = '\n'.join(f'<div id="scene-{n}" class="clip" data-composition-id="{n}" data-composition-src="compositions/{n}.html" data-start="{s}" data-duration="{d}" data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080"></div>' for n,s,d in SCENES)
    variables = json.dumps([{'id':'product','type':'string','label':'Product name','default':'cli-ping'}, {'id':'ground','type':'color','label':'Background','default':'#09090b'}, {'id':'ink','type':'color','label':'Text','default':'#fafafa'}, {'id':'brand','type':'color','label':'Completion','default':'#22c55e'}, {'id':'attention','type':'color','label':'Attention','default':'#f59e0b'}])
    (OUT/'index.html').write_text(f'''<!doctype html>
<html lang="en" data-composition-variables='{html.escape(variables, quote=True)}'>
<head><meta charset="utf-8"><meta name="viewport" content="width=1920,height=1080"><title>cli-ping — The Waiting Game</title><script src="assets/vendor/gsap.min.js"></script><link rel="stylesheet" href="assets/film.css"></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="39.5" data-width="1920" data-height="1080" data-fps="30">{hosts}
<audio id="film-mix" class="clip" src="assets/audio/final-mix.wav" data-start="0" data-duration="39.5" data-track-index="2" data-track-kind="audio" data-volume="1"></audio></div>
<script>window.__timelines=window.__timelines||{{}};window.__timelines.main=gsap.timeline({{paused:true}});</script></body></html>''',encoding='utf-8')
    assert len(SCENES)==8 and SCENES[-1][1]+SCENES[-1][2]==39.5
    assert all(start+duration==SCENES[i+1][1] for i,(_,start,duration) in enumerate(SCENES[:-1]))
    print('Eight scenes written; 39.5-second contiguous timeline; command complete at 36.25s.')

if __name__ == '__main__':
    build()
