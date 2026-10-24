import json,urllib.request,subprocess
from pathlib import Path
n=0
def rpc(name,args={},path='/mcp'):
 global n;n+=1
 b=json.dumps({'jsonrpc':'2.0','id':n,'method':'tools/call','params':{'name':name,'arguments':args}}).encode()
 r=json.load(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8788'+path,b,{'Content-Type':'application/json','Accept':'application/json, text/event-stream'}),timeout=45))
 assert 'result' in r,r
 d=r['result'];assert not d.get('isError'),name
 return d
checks=[('netease_enhanced_catalog',{}),('netease_enhanced_catalog',{'group':'write','action':'reply'}),('netease_enhanced_explore',{'action':'search','params':{'query':'陈粒','kind':'artist'}}),('netease_enhanced_comments',{'action':'list','params':{'kind':'song','songId':'29764564'}}),('netease_enhanced_comments',{'action':'thread','params':{'kind':'song','songId':'29764564','commentId':'24731624'}}),('netease_enhanced_events',{'action':'mine'}),('netease_enhanced_social',{'action':'follows','params':{'userId':'8981623425'}}),('netease_enhanced_account',{'action':'identity'}),('netease_enhanced_write',{'action':'publish','params':{'kind':'text','text':'disabled verification'},'requestId':'acceptance-disabled-001'})]
for name,args in checks:
 d=rpc(name,args);data=json.loads(d['content'][0]['text']);size=len(json.dumps(d,ensure_ascii=False).encode());assert size<=6000,(name,size)
 if name=='netease_enhanced_write':assert data.get('reason')=='WRITES_DISABLED'
 else:assert data.get('status','SUCCESS')=='SUCCESS',(name,data)
 print(json.dumps({'tool':name,'status':data.get('status','SUCCESS'),'bytes':size,'count':len(data.get('items',[]))}),flush=True)
for name,args in [('jarvis_memory_health',{}),('jarvis_round_get_status',{}),('jarvis_memory_get_personality',{}),('netease_together_now',{}),('netease_together_realtime_status',{}),('netease_search_songs',{'query':'陈粒','limit':5}),('netease_my_playlists',{'limit':5}),('netease_daily_recommend',{'limit':5})]:
 d=rpc(name,args);print(json.dumps({'legacyTool':name,'result':'PASS'}),flush=True)
 if name=='netease_together_realtime_status':print(json.dumps({'realtimeConnected':d.get('structuredContent',{}).get('connected'),'credentialsReady':d.get('structuredContent',{}).get('credentialsReady')}),flush=True)
print(subprocess.check_output(['systemctl','show','cove-enhanced','cove-bridge','cove-gateway','-p','Id','-p','MainPID','-p','ActiveState','-p','MemoryCurrent','-p','NRestarts'],text=True))
assert not Path('/var/lib/cove-enhanced/writes.json').exists(),'disabled writes should not create journal'
print('ACCEPTANCE_PASS')
