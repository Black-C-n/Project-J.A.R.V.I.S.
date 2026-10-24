import subprocess,shutil,datetime,urllib.request,time,json
from pathlib import Path
stage=Path('/home/admin/cove-enhanced-stage-20261023');api=Path('/opt/jarvis-enhanced-v4.41.1/jarvis-bootstrap.cjs');app=Path('/home/admin/cove-resonance');b=Path('/var/backups/jarvis-share-profile-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'));b.mkdir(mode=0o700)
assert '# fail 0' in (stage/'profile-tests.log').read_text()
shutil.copy2(api,b/'bootstrap.cjs')
try:
 shutil.copy2(stage/'ops/enhanced-bootstrap.cjs',api)
 shutil.copy2(stage/'ops/enhanced-bootstrap.cjs',app/'ops/enhanced-bootstrap.cjs');shutil.chown(app/'ops/enhanced-bootstrap.cjs',user='admin',group='admin')
 shutil.copy2(stage/'test/enhancedTransport.test.ts',app/'test/enhancedTransport.test.ts');shutil.chown(app/'test/enhancedTransport.test.ts',user='admin',group='admin')
 subprocess.run(['systemctl','restart','cove-enhanced'],check=True)
 for i in range(50):
  try:urllib.request.urlopen('http://127.0.0.1:3001/',timeout=2);break
  except Exception:time.sleep(1)
 else:raise RuntimeError('startup unavailable')
 print(json.dumps({'deployed':True,'scope':'Enhanced share route missing client-profile defaults only','publicWrites':0,'backup':str(b)}))
except:
 shutil.copy2(b/'bootstrap.cjs',api);subprocess.run(['systemctl','restart','cove-enhanced'],check=True);raise
