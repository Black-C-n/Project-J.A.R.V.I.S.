import json,hashlib,sqlite3,subprocess,shutil,time,urllib.request,datetime
from pathlib import Path
app=Path('/home/admin/cove-resonance');stage=Path('/home/admin/cove-enhanced-stage-20261023');b=Path('/var/backups/jarvis-round-unlimited-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'));b.mkdir(mode=0o700)
files=['src/memory/rounds.ts','src/memory/captureRound.ts','src/memory/registerV03.ts','src/profiles.ts','test/memoryV03.test.ts']
assert '# fail 0' in (stage/'round-tests.log').read_text()
subprocess.run(['tar','-czf',str(b/'code.tgz'),'-C',str(app),'src','dist','test'],check=True)
c=sqlite3.connect('file:/var/lib/cove-memory/memory.sqlite?mode=ro',uri=True);target=sqlite3.connect(str(b/'memory.sqlite'));c.backup(target);target.close();c.close()
subprocess.run(['systemctl','stop','cove-bridge'],check=True)
def fingerprint():
 c=sqlite3.connect('file:/var/lib/cove-memory/memory.sqlite?mode=ro',uri=True);result=hashlib.sha256('\n'.join(c.iterdump()).encode()).hexdigest();c.close();return result
before=fingerprint()
try:
 for name in files:
  shutil.copy2(stage/name,app/name);shutil.chown(app/name,user='admin',group='admin')
  if name.startswith('src/'):
   dest='dist/'+name[:-3]+'.js';shutil.copy2(stage/dest,app/dest);shutil.chown(app/dest,user='admin',group='admin')
 assert fingerprint()==before
 subprocess.run(['systemctl','start','cove-bridge'],check=True)
 for i in range(30):
  try:
   req=urllib.request.Request('http://127.0.0.1:8788/mcp',json.dumps({'jsonrpc':'2.0','id':1,'method':'tools/list','params':{}}).encode(),{'Content-Type':'application/json','Accept':'application/json, text/event-stream'})
   tools=json.load(urllib.request.urlopen(req,timeout=5))['result']['tools'];break
  except Exception:time.sleep(1)
 assert len(tools)==60
 desc=next(t['description'] for t in tools if t['name']=='jarvis_round_begin');assert 'without a fixed time limit' in desc
 result={'deployed':True,'backup':str(b),'databaseUnchanged':True,'tools':len(tools),'beginDescription':desc}
 (b/'result.json').write_text(json.dumps(result,indent=2));print(json.dumps(result))
except:
 subprocess.run(['systemctl','stop','cove-bridge'],check=True);subprocess.run(['tar','-xzf',str(b/'code.tgz'),'-C',str(app)],check=True);subprocess.run(['systemctl','start','cove-bridge'],check=True);raise
