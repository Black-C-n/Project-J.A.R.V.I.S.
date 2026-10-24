import json,hashlib,sqlite3,subprocess,shutil,os,time,urllib.request
from pathlib import Path
app=Path('/home/admin/cove-resonance');stage=Path('/home/admin/cove-enhanced-stage-20261023');backup=Path('/var/backups/jarvis-enhanced-20261023');unit=Path('/etc/systemd/system/cove-bridge.service.d/40-enhanced.conf')
def rpc(method,params={},path='/mcp'):
 b=json.dumps({'jsonrpc':'2.0','id':1,'method':method,'params':params}).encode()
 return json.load(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8788'+path,b,{'content-type':'application/json','accept':'application/json, text/event-stream'}),timeout=30))['result']
def db_snapshot():
 out={}
 for name in ['memory','playback-evidence']:
  c=sqlite3.connect('file:/var/lib/cove-memory/'+name+'.sqlite?mode=ro',uri=True);c.execute('BEGIN')
  assert c.execute('pragma integrity_check').fetchone()==('ok',)
  schema=c.execute("select type,name,sql from sqlite_master where name not like 'sqlite_%' order by type,name").fetchall()
  counts={t[0]:c.execute('select count(*) from "'+t[0]+'"').fetchone()[0] for t in c.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%'").fetchall()}
  h=hashlib.sha256()
  if name=='memory':
   for t in sorted(counts):
    h.update(t.encode())
    for row in c.execute('select * from "'+t+'" order by rowid'):h.update(json.dumps(row,ensure_ascii=False,default=str).encode())
  out[name]={'schema':hashlib.sha256(json.dumps(schema).encode()).hexdigest(),'counts':counts,'records':h.hexdigest() if name=='memory' else None};c.close()
 return out
def call(*args):return subprocess.run(args,check=True,capture_output=True,text=True).stdout
assert '# fail 0' in (stage/'stage-tests.log').read_text(), 'stage tests required'
assert hashlib.sha256((app/'src/mcp.ts').read_bytes()).hexdigest()=='4ab3c54989103655170d999f4a3553e1d72ab8aa9d474e8a59666d0b27d377d2','production source changed'
old=rpc('tools/list')['tools'];assert len(old)==53
health=json.load(urllib.request.urlopen('http://127.0.0.1:8788/'))
assert health['queue']['conversation']['pending']==0 and health['queue']['conversation']['reserved']==0,'queued conversations: defer restart'
assert not unit.exists(),'existing enhancement config requires review'
(backup/'predeploy-db.json').write_text(json.dumps(db_snapshot(),indent=2))
(backup/'tools-predeploy.json').write_text(json.dumps(old))
(backup/'bridge-unit-before.txt').write_text(call('systemctl','cat','cove-bridge'))
gateway=call('systemctl','show','cove-gateway','-p','MainPID')
call('tar','-czf',str(backup/'code-predeploy.tgz'),'-C',str(app),'src','dist','test')
for folder in ['/var/lib/cove-enhanced','/var/lib/cove-enhanced/assets']:
 Path(folder).mkdir(mode=0o700,exist_ok=True);shutil.chown(folder,user='admin',group='admin');os.chmod(folder,0o700)
try:
 call('systemctl','stop','cove-bridge')
 before=db_snapshot();(backup/'quiesced-db-before.json').write_text(json.dumps(before,indent=2))
 for name in ['src/enhanced','dist/src/enhanced']:
  shutil.copytree(stage/name,app/name,dirs_exist_ok=True)
 for name in ['src/mcp.ts','dist/src/mcp.js','test/enhanced.test.ts']:shutil.copy2(stage/name,app/name)
 for folder in ['src/enhanced','dist/src/enhanced']:
  for p in (app/folder).rglob('*'):shutil.chown(p,user='admin',group='admin')
 for name in ['src/mcp.ts','dist/src/mcp.js','test/enhanced.test.ts']:shutil.chown(app/name,user='admin',group='admin')
 unit.parent.mkdir(exist_ok=True)
 unit.write_text('[Service]\nEnvironment=ENHANCED_ENABLED=true\nEnvironment=ENHANCED_WRITES_ENABLED=false\nEnvironment=ENHANCED_BASE_URL=http://127.0.0.1:3001\nEnvironment=ENHANCED_DEFAULT_ITEMS=5\nEnvironment=ENHANCED_MAX_ITEMS=10\nEnvironment=ENHANCED_MAX_BYTES=6000\nEnvironment=ENHANCED_WRITE_INTERVAL_SECONDS=120\nEnvironment=ENHANCED_WRITES_PER_DAY=20\nEnvironment=ENHANCED_JOURNAL_PATH=/var/lib/cove-enhanced/writes.json\nEnvironment=ENHANCED_ASSET_DIR=/var/lib/cove-enhanced/assets\n')
 after=db_snapshot();assert before==after,'database changed during deployment'
 call('systemctl','daemon-reload');call('systemctl','start','cove-bridge')
 for i in range(30):
  try:new=rpc('tools/list')['tools'];break
  except Exception:time.sleep(1)
 else:raise RuntimeError('bridge unavailable')
 assert len(new)==60
 oldmap={t['name']:t for t in old};newmap={t['name']:t for t in new}
 assert all(newmap[k]==v for k,v in oldmap.items()),'legacy tool schemas changed'
 for path in ['/mcp','/mcp/music']:
  assert len(rpc('tools/list',path=path)['tools'])==60
  result=rpc('tools/call',{'name':'netease_enhanced_catalog','arguments':{}},path)
  assert json.loads(result['content'][0]['text'])['writesEnabled']==False
 assert gateway==call('systemctl','show','cove-gateway','-p','MainPID')
 (backup/'quiesced-db-after.json').write_text(json.dumps(after,indent=2));(backup/'tools-after.json').write_text(json.dumps(new))
 print(json.dumps({'deployment':'PASS','tools':60,'legacySchemasUnchanged':53,'databaseUnchangedDuringDeployment':True,'gatewayPidUnchanged':True,'writesEnabled':False}))
except Exception:
 call('systemctl','stop','cove-bridge')
 shutil.copy2(backup/'code-predeploy.tgz',backup/'rollback-used.tgz')
 call('tar','-xzf',str(backup/'code-predeploy.tgz'),'-C',str(app))
 if unit.exists():unit.unlink()
 call('systemctl','daemon-reload');call('systemctl','start','cove-bridge')
 print('ROLLED_BACK_OLD_INTEGRATION_DATABASE_UNTOUCHED')
 raise
