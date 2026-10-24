import subprocess,shutil,datetime,json,hashlib
from pathlib import Path
app=Path('/home/admin/cove-resonance');stage=Path('/home/admin/cove-enhanced-stage-20261023');api=Path('/opt/jarvis-enhanced-v4.41.1/jarvis-bootstrap.cjs');b=Path('/var/backups/jarvis-publish-diagnostics-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'));b.mkdir(mode=0o700)
assert '# fail 0' in (stage/'publish-tests.log').read_text()
shutil.copy2(api,b/'bootstrap.cjs');subprocess.run(['tar','-czf',str(b/'enhanced.tgz'),'-C',str(app),'src/enhanced','dist/src/enhanced','test/enhanced.test.ts'],check=True)
j=Path('/var/lib/cove-enhanced/writes.json');before=hashlib.sha256(j.read_bytes()).hexdigest()
try:
 subprocess.run(['systemctl','stop','cove-bridge'],check=True)
 for name in ['src/enhanced/client.ts','src/enhanced/writer.ts','dist/src/enhanced/client.js','dist/src/enhanced/writer.js','test/enhanced.test.ts']:
  shutil.copy2(stage/name,app/name);shutil.chown(app/name,user='admin',group='admin')
 s=api.read_text();s=s.replace("const axios = require('axios').default;","require('./util/apicache').options({enabled:false});\nconst axios = require('axios').default;");api.write_text(s)
 subprocess.run(['systemctl','restart','cove-enhanced'],check=True);subprocess.run(['systemctl','start','cove-bridge'],check=True)
 assert hashlib.sha256(j.read_bytes()).hexdigest()==before
 print(json.dumps({'deployed':True,'backup':str(b),'oldUnknownClaimUnchanged':True,'publicWritesSent':0,'httpCacheEnabled':False}))
except:
 subprocess.run(['systemctl','stop','cove-bridge'],check=True);subprocess.run(['tar','-xzf',str(b/'enhanced.tgz'),'-C',str(app)],check=True);shutil.copy2(b/'bootstrap.cjs',api);subprocess.run(['systemctl','restart','cove-enhanced'],check=True);subprocess.run(['systemctl','start','cove-bridge'],check=True);raise

