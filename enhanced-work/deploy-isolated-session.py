import json,subprocess,shutil,os,hashlib,time,urllib.request,datetime
from pathlib import Path
app=Path('/home/admin/cove-resonance');stage=Path('/home/admin/cove-enhanced-stage-20261023');api=Path('/opt/jarvis-enhanced-v4.41.1/jarvis-bootstrap.cjs');folder=Path('/var/lib/cove-enhanced/isolated-login-20261023');auth=Path('/var/lib/cove-enhanced/auth');cookie=auth/'cookie.txt'
units=[Path('/etc/systemd/system/cove-bridge.service.d/50-enhanced-session.conf'),Path('/etc/systemd/system/cove-enhanced.service.d/50-enhanced-session.conf')]
b=Path('/var/backups/jarvis-isolated-session-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'));b.mkdir(mode=0o700)
assert '# fail 0' in (stage/'session-tests.log').read_text()
assert all(not p.exists() for p in units)
value=(folder/'authenticated-cookie.txt').read_text().strip();assert 'MUSIC_U=' in value and 'deviceId=' in value
# A verified, independently issued login cookie; never alter the legacy .env.
legacy=hashlib.sha256((app/'.env').read_bytes()).hexdigest()
for name in ['src/enhanced/register.ts','dist/src/enhanced/register.js','ops/enhanced-bootstrap.cjs','test/enhanced.test.ts']:
 if (app/name).exists():dest=b/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(app/name,dest)
shutil.copy2(api,b/'bootstrap.cjs')
auth.mkdir(mode=0o700,exist_ok=True);shutil.chown(auth,user='admin',group='admin');cookie.write_text(value);cookie.chmod(0o600);shutil.chown(cookie,user='admin',group='admin')
verifydir=Path('/var/lib/cove-enhanced/verifications');verifydir.mkdir(mode=0o700,exist_ok=True);shutil.chown(verifydir,user='admin',group='admin')
try:
 subprocess.run(['systemctl','stop','cove-bridge'],check=True)
 for name in ['src/enhanced/register.ts','dist/src/enhanced/register.js','ops/enhanced-bootstrap.cjs','test/enhanced.test.ts']:
  shutil.copy2(stage/name,app/name);shutil.chown(app/name,user='admin',group='admin')
 shutil.copy2(stage/'ops/enhanced-bootstrap.cjs',api)
 for unit in units:unit.parent.mkdir(exist_ok=True);unit.write_text('[Service]\nEnvironment=ENHANCED_COOKIE_FILE='+str(cookie)+'\n')
 subprocess.run(['systemctl','daemon-reload'],check=True);subprocess.run(['systemctl','restart','cove-enhanced'],check=True)
 for i in range(50):
  try:urllib.request.urlopen('http://127.0.0.1:3001/',timeout=2);break
  except Exception:time.sleep(1)
 else:raise RuntimeError('enhanced startup unavailable')
 subprocess.run(['systemctl','start','cove-bridge'],check=True)
 reqdata=json.dumps({'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':'netease_enhanced_account','arguments':{'action':'identity'}}}).encode()
 for i in range(20):
  try:r=json.load(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8788/mcp',reqdata,{'Content-Type':'application/json','Accept':'application/json, text/event-stream'}),timeout=15));break
  except Exception:time.sleep(1)
 d=json.loads(r['result']['content'][0]['text']);assert d['status']=='SUCCESS' and str(d['item']['userId'])=='8981623425'
 assert hashlib.sha256((app/'.env').read_bytes()).hexdigest()==legacy
 print(json.dumps({'isolatedSessionActive':True,'verifiedUserId':d['item']['userId'],'legacyLoginUnchanged':True,'publicWrites':0,'backup':str(b)}))
except:
 for unit in units:
  if unit.exists():unit.unlink()
 for name in ['src/enhanced/register.ts','dist/src/enhanced/register.js','ops/enhanced-bootstrap.cjs','test/enhanced.test.ts']:
  if (b/name).exists():shutil.copy2(b/name,app/name)
 shutil.copy2(b/'bootstrap.cjs',api)
 subprocess.run(['systemctl','daemon-reload'],check=True);subprocess.run(['systemctl','restart','cove-enhanced'],check=True);subprocess.run(['systemctl','start','cove-bridge'],check=True);raise

