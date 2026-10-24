"""Interactive deployment helper; credentials are accepted only via hidden input."""
import getpass
import json
import sys
import paramiko

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect('47.116.64.108', username='root', password=getpass.getpass('SSH password: '), timeout=20)
print('CONNECTED', flush=True)
for line in sys.stdin:
    try:
        request = json.loads(line)
        if 'put' in request:
            with client.open_sftp() as sftp:
                sftp.put(request['put'], request['to'])
            print('UPLOADED', flush=True)
        else:
            _, out, err = client.exec_command(request['cmd'], timeout=90)
            print(out.read().decode('utf-8', errors='replace'), end='')
            print(err.read().decode('utf-8', errors='replace'), end='')
            print('EXIT', out.channel.recv_exit_status(), flush=True)
    except Exception as exc:
        print(type(exc).__name__, str(exc), flush=True)
