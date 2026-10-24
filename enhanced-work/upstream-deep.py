import json,urllib.request
from pathlib import Path
base='https://api.github.com/repos/NeteaseCloudMusicApiEnhanced/api-enhanced/'
def get(path):return json.load(urllib.request.urlopen(urllib.request.Request(base+path,headers={'User-Agent':'compat-audit'}),timeout=25))
result={}
for sha in ['6ce6b84015','a71eaf76f0']:
 try:
  d=get('commits/'+sha);result[sha]={'date':d['commit']['committer']['date'],'message':d['commit']['message'],'patches':[f.get('patch','') for f in d['files'] if f['filename']=='module/share_resource.js']}
 except Exception as e:result[sha]=type(e).__name__
for number in [60,264,237]:
 try:
  d=get('issues/'+str(number));result[str(number)]={'title':d['title'],'body':(d.get('body') or '')[:4000]}
 except Exception as e:result[str(number)]=type(e).__name__
try:
 comments=get('issues/174/comments?per_page=100');result['174comments']=[{'user':c['user']['login'],'body':c['body'][:2500]} for c in comments if any(x in c['body'].lower() for x in ['分享','250','share','appver','9.1.65','9.5.61','checktoken'])]
except Exception as e:result['174comments']=type(e).__name__
Path('/tmp/jarvis-upstream-deep.json').write_text(json.dumps(result,ensure_ascii=True,indent=2));print('RESEARCH_SAVED')
