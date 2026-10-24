import json,urllib.request,urllib.error,difflib
from pathlib import Path
base='https://api.github.com/repos/NeteaseCloudMusicApiEnhanced/api-enhanced/'
def get(url):
    return urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'jarvis-compat-audit'}),timeout=15).read()
try:
    repo=json.loads(get(base));branch=repo['default_branch']
    release=json.loads(get(base+'releases/latest'))
    print(json.dumps({'defaultBranch':branch,'latestRelease':release['tag_name']}))
    for file in ['module/share_resource.js','module/register_checktoken_v3.js','util/request.js','util/crypto.js']:
        head=get('https://raw.githubusercontent.com/NeteaseCloudMusicApiEnhanced/api-enhanced/'+branch+'/'+file).decode()
        current=Path('/opt/jarvis-enhanced-v4.41.1',file).read_text()
        diff=list(difflib.unified_diff(current.splitlines(),head.splitlines(),fromfile='deployed/'+file,tofile='upstream/'+file))
        print(json.dumps({'file':file,'changed':bool(diff),'diffLines':len(diff)}))
        if diff: print('\n'.join(diff[:140]))
except urllib.error.HTTPError as e: print(json.dumps({'researchError':'HTTPError','status':e.code,'rateRemaining':e.headers.get('X-RateLimit-Remaining'),'rateReset':e.headers.get('X-RateLimit-Reset')}))
except Exception as e: print(json.dumps({'researchError':type(e).__name__}))
