"""Original deterministic electronic score, effects, ducking and narration mix."""
from pathlib import Path
import json
import subprocess
import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent
AUDIO = ROOT / 'composition/assets/audio'
RATE = 48000
LENGTH = 39.5
TIME = np.arange(round(RATE * LENGTH)) / RATE
RNG = np.random.default_rng(20261212)

def add(bus, signal, start, pan=0):
    offset = round(start * RATE)
    stop = min(len(bus), offset + len(signal))
    samples = signal[:stop-offset]
    bus[offset:stop, 0] += samples * (1-pan*0.3)
    bus[offset:stop, 1] += samples * (1+pan*0.3)

def tone(frequency, duration, gain=1, decay=5):
    t = np.arange(round(duration*RATE))/RATE
    envelope = (1-np.exp(-t*180)) * np.exp(-t*decay) * np.minimum(1, (duration-t)*50)
    return gain * envelope * (np.sin(2*np.pi*frequency*t) + 0.14*np.sin(2*np.pi*frequency*2*t))

def main():
    music = np.zeros((len(TIME),2))
    effects = np.zeros_like(music)
    voice = np.zeros_like(music)
    # Sparse minor harmony; the whole sound field withdraws for the stalled-terminal joke.
    for start, duration, root in [(0,4,110),(4,5,98),(14,4,146.83),(18,6,110),(24,5,130.81),(29,6.5,98),(35.5,4,110)]:
        t=np.arange(round(duration*RATE))/RATE
        envelope=np.minimum(1,t/0.35)*np.minimum(1,(duration-t)/0.65)
        pad=sum(np.sin(2*np.pi*root*ratio*t + 0.08*np.sin(t*0.7)) for ratio in [1,1.5,2,2.4])
        add(music,pad*envelope*0.010,start,-0.25)
        beat=start
        i=0
        while beat < start+duration-0.15:
            add(music,tone(root*[1,2,1.5,2.4][i%4],0.55,0.028,7),beat,(-1 if i%2 else 1)*0.6)
            if start>=14:
                kick_t=np.arange(round(0.18*RATE))/RATE
                kick=np.sin(2*np.pi*(48*kick_t+3*(1-np.exp(-kick_t*30))))*np.exp(-kick_t*28)*0.05
                add(music,kick,beat)
            beat += 0.625
            i += 1
    for i in range(28):
        duration=0.027
        t=np.arange(round(duration*RATE))/RATE
        click=(RNG.normal(0,1,len(t))*0.022+np.sin(2*np.pi*1450*t)*0.018)*np.exp(-t*190)
        add(effects,click,0.23+i*0.047,(-1 if i%2 else 1)*0.35)
    for start in [4.8,5.9,6.8,7.5,8.15]:
        t=np.arange(round(RATE*0.15))/RATE
        swipe=RNG.normal(0,1,len(t))
        swipe=np.convolve(swipe,np.ones(17)/17,mode='same')*np.sin(np.pi*t/0.15)*0.045
        add(effects,swipe,start,0.5)
    # beat-locked: 14.00s, cursor-to-brand reveal.
    add(effects,tone(55,1.6,0.15,4)+tone(110,1.6,0.04,5),14)
    for start in [19,19.22]:
        add(effects,tone(880,0.22,0.085,20)+tone(1320,0.22,0.025,21),start,0.25)
    add(effects,tone(180,0.08,0.07,35),22)
    for i,f in enumerate([659.25,987.77,1318.51]):
        add(effects,tone(f,0.75,0.065,6),26+i*0.12,0.3)
    for i,f in enumerate([440,660,990]):
        add(effects,tone(f,0.7,0.065,7),38.75+i*0.1)
    segments=json.loads((ROOT/'narration.json').read_text())
    timing=[]
    duck=np.ones(len(TIME))
    for segment in segments:
        data,sample_rate=sf.read(AUDIO/f"voice-{segment['scene']}.wav")
        if data.ndim>1:
            data=data.mean(axis=1)
        duration=len(data)/sample_rate
        if segment['start']+duration>segment['end']:
            raise ValueError(f"Narration overruns {segment['scene']}: {duration:.3f}s")
        signal=np.interp(np.arange(round(duration*RATE))/RATE,np.arange(len(data))/sample_rate,data)
        add(voice,signal*0.82,segment['start'])
        begin=segment['start']
        end=begin+duration
        envelope=np.clip((TIME-(begin-0.12))/0.12,0,1)*np.clip(((end+0.2)-TIME)/0.2,0,1)
        duck=np.minimum(duck,1-envelope*0.62)
        timing.append({**segment,'duration':duration,'audio_end':end})
    music*=duck[:,None]
    fade=np.minimum(1,TIME/0.08)*np.minimum(1,(LENGTH-TIME)/0.25)
    mix=(music+effects+voice)*fade[:,None]
    assert np.isfinite(mix).all() and np.max(np.abs(mix)) < 1, 'Raw mix clipping'
    sf.write(AUDIO/'music.wav',music,RATE,subtype='PCM_16')
    sf.write(AUDIO/'effects.wav',effects,RATE,subtype='PCM_16')
    sf.write(AUDIO/'premix.wav',mix,RATE,subtype='PCM_24')
    subprocess.run(['ffmpeg','-hide_banner','-y','-i',str(AUDIO/'premix.wav'),'-af','loudnorm=I=-16:TP=-1.5:LRA=9','-ar',str(RATE),'-c:a','pcm_s16le',str(AUDIO/'final-mix.wav')],check=True,stdout=subprocess.DEVNULL,stderr=(ROOT/'evidence/audio-normalize.log').open('w'))
    (ROOT/'voice-timing.json').write_text(json.dumps(timing,indent=2)+'\n')
    print(json.dumps([{'scene':s['scene'],'start':s['start'],'duration':round(s['duration'],3),'end':round(s['audio_end'],3)} for s in timing]))
    print('Original score, effects and -16 LUFS target mix written; no narration overruns.')

if __name__=='__main__':
    main()
