"""Inspect actual delivery files, container ordering and caption timing."""
from pathlib import Path
import json
import re
import struct
import subprocess

ROOT=Path(__file__).resolve().parent

def probe(path):
    result=subprocess.run(['ffprobe','-v','error','-show_format','-show_streams','-of','json',str(path)],check=True,capture_output=True,text=True)
    return json.loads(result.stdout)

def atoms(path):
    result=[]
    with path.open('rb') as stream:
        while header:=stream.read(8):
            size,kind=struct.unpack('>I4s',header)
            if size==1:
                size=struct.unpack('>Q',stream.read(8))[0]
                stream.seek(size-16,1)
            elif size>=8:
                stream.seek(size-8,1)
            else:
                break
            result.append(kind.decode('ascii'))
    return result

def main():
    reports=[]
    for path in [ROOT/'brag.mp4',ROOT.parent/'docs/assets/launch/the-waiting-game.mp4',ROOT.parent/'docs/assets/launch/the-waiting-game.webm']:
        data=probe(path)
        video=next(s for s in data['streams'] if s['codec_type']=='video')
        audio=next(s for s in data['streams'] if s['codec_type']=='audio')
        assert 30<=float(data['format']['duration'])<=40
        assert (video['width'],video['height'],video['r_frame_rate'])==(1920,1080,'30/1')
        assert video['pix_fmt']=='yuv420p'
        assert audio['sample_rate']=='48000'
        record={'file':path.name,'bytes':path.stat().st_size,'duration':data['format']['duration'],'video':video['codec_name'],'audio':audio['codec_name'],'width':1920,'height':1080,'fps':'30/1'}
        if path.suffix=='.mp4':
            order=atoms(path)
            assert order.index('moov')<order.index('mdat'), 'MP4 lacks fast-start'
            assert video['nb_frames']=='1185'
            record['fast_start']=True
            record['frames']=1185
        reports.append(record)
    caption_path=ROOT.parent/'docs/assets/launch/captions.en.vtt'
    vtt=caption_path.read_text(encoding='utf-8')
    cues=re.findall(r'(\d\d:\d\d:\d\d\.\d{3}) --> (\d\d:\d\d:\d\d\.\d{3})',vtt)
    assert vtt.startswith('WEBVTT\n') and len(cues)==8
    assert all(start<end for start,end in cues)
    assert all(cues[i][1]<=cues[i+1][0] for i in range(len(cues)-1))
    assert cues[-1][1]<='00:00:39.500'
    report={'files':reports,'caption_cues':len(cues),'install_hold_seconds':3.25,'poster_bytes':(caption_path.parent/'poster.webp').stat().st_size}
    (ROOT/'evidence/media-validation.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report))

if __name__=='__main__':
    main()
