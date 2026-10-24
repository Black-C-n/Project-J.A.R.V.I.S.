"""Explicit administrator release command, never run by the service or tests.
Requires a separately built/tested staging tree. Does not migrate Memory v1.
"""
import pathlib, subprocess, shutil, json, time, hashlib

app=pathlib.Path('/home/admin/cove-resonance')
stage=pathlib.Path('/home/admin/cove-memory-v02-stage-20261021')
backup=pathlib.Path('/root/cove-memory-v02-backup-20261021')
drop=pathlib.Path('/etc/systemd/system/cove-bridge.service.d/40-jarvis-memory-v02.conf')
evidence=pathlib.Path('/var/lib/cove-memory/playback-evidence.sqlite')
def run(*args,**kw): return subprocess.run(args,check=True,**kw)
assert not backup.exists() and not drop.exists() and not evidence.exists(), 'Fresh release paths required'
assert 'tests 143' in (stage/'test.log').read_text() and 'fail 0' in (stage/'test.log').read_text(), 'Node22 tests required'
assert (stage/'dist/src/memory/playbackEvidence.js').exists()
assert 'process.env.BRIDGE_HOST ?? "127.0.0.1"' in (stage/'src/server.ts').read_text()
backup.mkdir(mode=0o700)
run('tar','-czf',str(backup/'code-before.tgz'),'-C',str(app),'src','dist','test','docs','ops','.env.example')
files=['src/server.ts','src/mcp.ts','src/netease/client.ts','src/netease/accountTools.ts','src/netease/realtimeTransport.ts','src/netease/togetherWorker.ts']
files += [str(p.relative_to(stage)) for p in (stage/'src/memory').glob('*.ts')]
(backup/'manifest.json').write_text(json.dumps({'files':files,'time':time.time()},indent=2))
run('systemctl','show','cove-bridge','cove-gateway','-p','MainPID','-p','ActiveState',stdout=(backup/'service-before.txt').open('w'))
# Snapshot original logical tables read-only, without exposing stored content.
fingerprint_js="""import {DatabaseSync} from 'node:sqlite'; import {createHash} from 'node:crypto';
const db=new DatabaseSync('/var/lib/cove-memory/memory.sqlite',{readOnly:true});db.exec('BEGIN');
const hash=createHash('sha256');for(const table of ['tracks','listening_sessions','music_decisions','task_runs','personality_snapshots','memory_requests']) {
 hash.update(table);for(const row of db.prepare('SELECT * FROM '+table+' ORDER BY rowid').iterate()) hash.update(JSON.stringify(row));
} console.log(hash.digest('hex'));db.exec('ROLLBACK');db.close();"""
def fingerprint():return subprocess.check_output(['node','--input-type=module','-e',fingerprint_js],text=True).strip()
before=fingerprint();(backup/'memory-before.sha256').write_text(before)
stopped=False
try:
    run('systemctl','stop','cove-bridge');stopped=True
    # Initialize only the new, separately identified evidence file.
    run('sudo','-u','admin','node',str(stage/'dist/src/memory/evidenceCli.js'),'init',str(evidence))
    evidence.chmod(0o600)
    for name in files:
        destination=app/name;destination.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(stage/name,destination)
        compiled=name.replace('src/','dist/src/',1).replace('.ts','.js')
        (app/compiled).parent.mkdir(parents=True,exist_ok=True);shutil.copy2(stage/compiled,app/compiled)
    for directory in ['test','docs','ops']:
        shutil.copytree(stage/directory,app/directory,dirs_exist_ok=True)
    shutil.copy2(stage/'.env.example',app/'.env.example')
    for name in files:
        for path in [app/name,app/name.replace('src/','dist/src/',1).replace('.ts','.js')]:
            shutil.chown(path,user='admin',group='admin')
    drop.write_text('[Service]\nEnvironment=JARVIS_EVIDENCE_DB='+str(evidence)+'\n')
    run('systemctl','daemon-reload');run('systemctl','start','cove-bridge');stopped=False
    time.sleep(3)
    with (backup/'smoke-after.log').open('w') as log:run('node',str(app/'ops/memory-v02-smoke.mjs'),stdout=log,stderr=subprocess.STDOUT)
    after=fingerprint();(backup/'memory-after.sha256').write_text(after)
    assert before==after, 'Memory changed during window; investigate concurrent external traffic'
    run('systemctl','is-active','cove-bridge','cove-gateway')
    print('DEPLOYED; Memory v1 fingerprint unchanged; rollback archive:',backup)
except Exception:
    run('systemctl','stop','cove-bridge')
    run('tar','-xzf',str(backup/'code-before.tgz'),'-C',str(app))
    if drop.exists():drop.unlink()
    run('systemctl','daemon-reload');run('systemctl','start','cove-bridge')
    # Keep new sidecar and added files for forensic/recovery use; old code does not reference them.
    print('ROLLED_BACK; original Memory database was not restored or altered')
    raise
