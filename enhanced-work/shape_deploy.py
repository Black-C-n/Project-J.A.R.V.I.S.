import subprocess,shutil,json,urllib.request
from pathlib import Path
app=Path('/home/admin/cove-resonance');stage=Path('/home/admin/cove-enhanced-stage-20261023');backup=Path('/var/backups/jarvis-enhanced-20261023')
assert '# fail 0' in (stage/'stage-tests.log').read_text()
subprocess.run(['tar','-czf',str(backup/'before-shape-fix.tgz'),'-C',str(app),'src/enhanced','dist/src/enhanced'],check=True)
subprocess.run(['systemctl','stop','cove-bridge'],check=True)
try:
 for name in ['src/enhanced','dist/src/enhanced']:
  shutil.copytree(stage/name,app/name,dirs_exist_ok=True)
  for p in (app/name).rglob('*'):shutil.chown(p,user='admin',group='admin')
finally:subprocess.run(['systemctl','start','cove-bridge'],check=True)
print('SHAPE_FIX_DEPLOYED')
