import json,urllib.request,urllib.error,subprocess
from pathlib import Path
pid=subprocess.check_output(['systemctl','show','cove-bridge','-p','MainPID','--value'],text=True).strip()
env=dict(x.split(b'=',1) for x in Path('/proc/'+pid+'/environ').read_bytes().split(b'\0') if b'=' in x)
cookie=env[b'NETEASE_COOKIE'].decode()
def call(route,p={}):
 try:
  body=json.dumps(dict(p,cookie=cookie)).encode(); r=urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:3001'+route,body,{'Content-Type':'application/json'}),timeout=18);return json.load(r)
 except urllib.error.HTTPError as e:return {'httpError':e.code}
 except Exception as e:return {'error':type(e).__name__}
a=call('/user/account');uid=a.get('profile',{}).get('userId');print('identity',{'code':a.get('code'),'userId':uid,'name':a.get('profile',{}).get('nickname')},flush=True)
def shape(v,d=0):
 if d>2:return type(v).__name__
 if isinstance(v,dict):return {k:shape(w,d+1) for k,w in v.items() if k.lower() not in ['cookie','token','account']}
 if isinstance(v,list):return {'length':len(v),'first':shape(v[0],d+1) if v else None}
 return type(v).__name__
checks=[('/search',{'keywords':'陈粒','type':100,'limit':5}),('/artist/detail',{'id':'1007170'}),('/comment/new',{'id':'29764564','type':0,'pageSize':5,'sortType':2}),('/user/event',{'uid':uid,'limit':5}),('/user/follows',{'uid':uid,'limit':5}),('/artist/new/song',{'limit':5}),('/style/list',{}),('/style/song',{'tagId':'1000','size':5}),('/user/comment/history',{'uid':uid,'limit':5}),('/msg/comments',{'uid':uid,'limit':5}),('/listen/data/total',{})]
for route,p in checks:
 d=call(route,p);print(route,json.dumps(shape(d),ensure_ascii=False),flush=True)
 if route=='/comment/new' and d.get('data',{}).get('comments'):
  cid=d['data']['comments'][0]['commentId'];t=call('/comment/floor',{'id':'29764564','type':0,'parentCommentId':cid,'limit':5});print('comment_thread',cid,json.dumps(shape(t),ensure_ascii=False),flush=True)
