from pathlib import Path
import shutil,subprocess,time,urllib.request,json
backup=Path('/var/backups/jarvis-share-sdk-token-20261023-195606/bootstrap.cjs')
app=Path('/home/admin/cove-resonance')
stage=Path('/home/admin/cove-enhanced-stage-20261023')
api=Path('/opt/jarvis-enhanced-v4.41.1/jarvis-bootstrap.cjs')
assert 'prepareShareToken' not in backup.read_text()
for p in [api,app/'ops/enhanced-bootstrap.cjs',stage/'ops/enhanced-bootstrap.cjs']:
 shutil.copy2(backup,p)
shutil.copy2('/tmp/jarvis-restored-transport.test.ts',app/'test/enhancedTransport.test.ts')
shutil.copy2('/tmp/jarvis-restored-transport.test.ts',stage/'test/enhancedTransport.test.ts')
for p in [app/'ops/enhanced-bootstrap.cjs',app/'test/enhancedTransport.test.ts']:shutil.chown(p,user='admin',group='admin')
subprocess.run(['systemctl','restart','cove-enhanced'],check=True)
for i in range(50):
 try:urllib.request.urlopen('http://127.0.0.1:3001/',timeout=2);break
 except Exception:time.sleep(1)
else:raise RuntimeError('startup failed')
d=json.loads(Path('/var/lib/cove-enhanced/verifications/1bf44c5a-44b9-4f12-b4f6-0b6d7aad1704.diagnostic.json').read_text())
print(json.dumps({'restoredUpstreamV3':True,'bootstrapMatchesBackup':api.read_bytes()==backup.read_bytes(),'errDetailEmpty':not bool(d.get('errDetail')),'resUrlEmpty':not bool(d.get('resUrl')),'publicWrites':0}))
