import urllib.request,json,re
from pathlib import Path
def get(url):
    return urllib.request.urlopen(url,timeout=20).read().decode()
raw=get('https://ac.dun.163.com/v2/config/js?pn=YD00000558929251&cvk=&cb=jarvis')
body=json.loads(raw[raw.index('(')+1:raw.rindex(')')])
cfg=body['result']
host=cfg['ss'];version=cfg['v']
if isinstance(host,list):host=host[0]
url='https://'+host.strip('/')+'/'+str(version)+'/watchman.min.js'
if not (host.endswith('.126.net') or host.endswith('.163.com')):raise RuntimeError('unexpected static host')
src=get(url)
Path('/tmp/jarvis-watchman-core.js').write_text(src)
print(json.dumps({'source':url,'length':len(src)}))
for term in ['/v3/b','/v2/b','_getToken','getToken','businessId','businessKey']:
    matches=list(re.finditer(re.escape(term),src))
    print(json.dumps({'term':term,'matches':len(matches),'contexts':[src[max(0,m.start()-180):m.end()+300] for m in matches[:4]]}))
