"""Check package inventory, protected paths and source-only artifact hygiene."""
from pathlib import Path
import json
import re
import subprocess

ROOT=Path(__file__).resolve().parents[1]
PRODUCTION=ROOT/'brag-output'

def git(*args):
    return subprocess.run(['git',*args],cwd=ROOT,check=True,capture_output=True,text=True,encoding='utf-8').stdout

def main():
    baseline=json.loads((PRODUCTION/'evidence/baseline-package.json').read_text())['cli-ping']
    final=json.loads((PRODUCTION/'evidence/final-package.json').read_text())['cli-ping']
    assert [f['path'] for f in baseline['files']]==[f['path'] for f in final['files']]
    protected=git('diff','67afe00','--name-only','--','src','bin','test','package.json','.github','SECURITY.md','docs/AGENT_COMPATIBILITY.md','docs/EXTERNAL_QUALIFICATION_REPORT.md','independent-review')
    assert not protected.strip(), f'Protected files changed: {protected}'
    paths=git('ls-files','brag-output').splitlines()
    forbidden=['node_modules/','.voice-venv/','.hyperframes/','.waveform-cache/','evidence/']
    assert not [p for p in paths if any(part in p for part in forbidden)]
    diff=git('diff','67afe00','--no-ext-diff','--unified=0','--','brag-output','overrides','docs/assets/landing','scripts/check-site.py','README.md','CHANGELOG.md')
    added='\n'.join(line[1:] for line in diff.splitlines() if line.startswith('+') and not line.startswith('+++'))
    assert not re.search(r'(?:[CD]:[\\/](?:Users|DATA)[\\/]|/[cd]/(?:Users|DATA)/|github_pat_[A-Za-z0-9_]+|gh[pousr]_[A-Za-z0-9]{30,})',added)
    total_site_bytes=sum(p.stat().st_size for p in (ROOT/'site').rglob('*') if p.is_file())
    assert total_site_bytes<1000000000
    report={'package_paths':len(final['files']),'package_inventory_unchanged':True,'protected_paths_unchanged':True,'caches_excluded':True,'credential_path_scan':'pass','site_bytes':total_site_bytes,'baseline':'67afe00','branch':git('branch','--show-current').strip(),'stash_preserved':git('stash','list').strip().startswith('stash@{0}: On feat/production-readiness:')}
    assert report['stash_preserved']
    (PRODUCTION/'evidence/repository-validation.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report))

if __name__=='__main__':
    main()
