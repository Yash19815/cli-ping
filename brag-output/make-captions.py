"""Build closed captions from measured, non-overlapping narration segments."""
from pathlib import Path
import json
import textwrap

ROOT=Path(__file__).resolve().parent
MEDIA=ROOT.parent/'docs/assets/launch'

def timestamp(seconds):
    milliseconds=round(seconds*1000)
    minutes,milliseconds=divmod(milliseconds,60000)
    seconds,milliseconds=divmod(milliseconds,1000)
    return f'00:{minutes:02}:{seconds:02}.{milliseconds:03}'

def main():
    segments=json.loads((ROOT/'voice-timing.json').read_text())
    MEDIA.mkdir(parents=True,exist_ok=True)
    cues=['WEBVTT','']
    previous=0
    for index,segment in enumerate(segments,1):
        start,end=segment['start'],segment['audio_end']
        assert previous<=start<end<=39.5
        cues += [str(index),f'{timestamp(start)} --> {timestamp(end)}','\n'.join(textwrap.wrap(segment['text'],width=47)),'']
        previous=end
    (MEDIA/'captions.en.vtt').write_text('\n'.join(cues),encoding='utf-8')
    transcript='The Waiting Game — cli-ping\nEnglish narration transcript\n\n'+'\n\n'.join(s['text'] for s in segments)+'\n'
    (MEDIA/'transcript.txt').write_text(transcript,encoding='utf-8')
    (ROOT/'transcript.txt').write_text(transcript,encoding='utf-8')
    (ROOT/'share-copy.txt').write_text('You delegated the work. Your agent delegated the waiting. Stop watching your terminal with cli-ping.\n\nnpx cli-ping\nhttps://yash19815.github.io/cli-ping/\n',encoding='utf-8')
    print('Eight measured WebVTT cues and verbatim narration transcripts written.')

if __name__=='__main__':
    main()
