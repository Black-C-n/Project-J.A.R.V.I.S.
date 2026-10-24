import paramiko,getpass,json,sys
c=paramiko.SSHClient(); c.load_system_host_keys()
c.connect('47.116.64.108',username='root',password=getpass.getpass('SSH password: '),timeout=20)
print('READY',flush=True)
for line in sys.stdin:
 try:
  q=json.loads(line)
  if 'put' in q:
   s=c.open_sftp(); s.put(q['put'],q['to']); s.close(); print('UPLOADED',flush=True)
  elif 'get' in q:
   s=c.open_sftp(); s.get(q['get'],q['to']); s.close(); print('DOWNLOADED',flush=True)
  else:
   i,o,e=c.exec_command(q['cmd'],timeout=q.get('timeout',180)); print(o.read().decode(),end=''); print(e.read().decode(),end=''); print('EXIT',o.channel.recv_exit_status(),flush=True)
 except Exception as e: print(type(e).__name__,str(e),flush=True)
