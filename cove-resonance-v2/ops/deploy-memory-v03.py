"""Explicit administrator-only deployment; never invoked by MCP or the service.
Stage must have passed Node 22 tests/build. Preserve gateway and original data.
"""
import pathlib, subprocess, shutil, sqlite3, json, hashlib, time, sys, re

app=pathlib.Path('/home/admin/cove-resonance')
stage=pathlib.Path(sys.argv[1])
backup=pathlib.Path(sys.argv[2])
assert stage.parent==pathlib.Path('/home/admin') and not backup.exists()
manifest=json.loads((stage/'v03-manifest.json').read_text())
assert all(not p.startswith('/') and '..' not in pathlib.Path(p).parts for p in manifest)
log=(stage/'v03-tests.log').read_text()
assert ('# fail 0' in log or 'ℹ fail 0' in log) and int(re.search(r'tests (\d+)',log).group(1))>=161, 'Stage tests required'
assert (stage/'dist/src/memory/registerV03.js').exists()
backup.mkdir(mode=0o700)
def run(*args,**kw):return subprocess.run(args,check=True,**kw)
def snapshot(source,destination):
    origin=sqlite3.connect('file:'+str(source)+'?mode=ro',uri=True)
    target=sqlite3.connect(str(destination))
    try:
        origin.backup(target,pages=64)
        assert target.execute('pragma integrity_check').fetchone()==('ok',)
        assert not target.execute('pragma foreign_key_check').fetchall()
    finally:target.close();origin.close()
    destination.chmod(0o600)
def fingerprint():
    c=sqlite3.connect('file:/var/lib/cove-memory/memory.sqlite?mode=ro',uri=True)
    c.execute('begin');h=hashlib.sha256()
    for t in ['tracks','listening_sessions','music_decisions','task_runs','personality_snapshots','memory_requests']:
        h.update(t.encode())
        for row in c.execute('select * from '+t+' order by rowid'):h.update(json.dumps(row,ensure_ascii=False).encode())
    c.close();return h.hexdigest()
memory=pathlib.Path('/var/lib/cove-memory/memory.sqlite')
evidence=pathlib.Path('/var/lib/cove-memory/playback-evidence.sqlite')
# Backup with live WAL before any service or code changes.
snapshot(memory,backup/'memory-online.sqlite');snapshot(evidence,backup/'evidence-online.sqlite')
run('tar','-czf',str(backup/'code-before.tgz'),'-C',str(app),'src','dist','test','docs','ops')
gateway=subprocess.check_output(['systemctl','show','cove-gateway','-p','MainPID'],text=True)
(backup/'gateway-before.txt').write_text(gateway)
(backup/'manifest.json').write_text(json.dumps(manifest,indent=2))
try:
    run('systemctl','stop','cove-bridge')
    snapshot(memory,backup/'memory-quiesced.sqlite');snapshot(evidence,backup/'evidence-quiesced.sqlite')
    before=fingerprint();(backup/'legacy-before.sha256').write_text(before)
    # Migration uses the staged CLI, which makes another verified backup before DDL.
    migration_backup=backup/'migration';migration_backup.mkdir(mode=0o700);shutil.chown(migration_backup,user='admin',group='admin')
    # Root parent is 0700; use root for the CLI then restore database ownership.
    run('node',str(stage/'dist/src/memory/cli.js'),'migrate','--db',str(memory),'--backup-dir',str(migration_backup))
    for p in memory.parent.glob('memory.sqlite*'):shutil.chown(p,user='admin',group='admin');p.chmod(0o600)
    assert fingerprint()==before,'Legacy tables changed during migration'
    for name in manifest:
        dest=app/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(stage/name,dest);shutil.chown(dest,user='admin',group='admin')
        if name.startswith('src/') and name.endswith('.ts'):
            compiled=name.replace('src/','dist/src/',1)[:-3]+'.js'
            dest=app/compiled;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(stage/compiled,dest);shutil.chown(dest,user='admin',group='admin')
    run('systemctl','start','cove-bridge');time.sleep(3)
    with (backup/'smoke.log').open('w') as out:run('node',str(app/'ops/memory-v03-smoke.mjs'),stdout=out,stderr=subprocess.STDOUT)
    assert subprocess.check_output(['systemctl','show','cove-gateway','-p','MainPID'],text=True)==gateway
    run('systemctl','is-active','cove-bridge','cove-gateway')
    (backup/'legacy-after.sha256').write_text(fingerprint())
    print('DEPLOYED_V03',backup)
except Exception:
    run('systemctl','stop','cove-bridge')
    run('tar','-xzf',str(backup/'code-before.tgz'),'-C',str(app))
    # Old code's strict version gate needs this compatibility shim; retain v2 DB.
    # Never restore an old DB over new evaluations or drop additive tables.
    for p in [app/'src/memory/schema.ts',app/'dist/src/memory/schema.js']:
        data=p.read_text();p.write_text(data.replace('SCHEMA_VERSION = 1','SCHEMA_VERSION = 2'))
    run('systemctl','start','cove-bridge')
    print('ROLLED_BACK_CODE_WITH_SCHEMA2_COMPATIBILITY; DATABASE_RETAINED',backup)
    raise
