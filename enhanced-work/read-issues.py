import ast,pathlib
for l in pathlib.Path('enhanced-work/upstream-issues.log').read_text(encoding='utf-8').splitlines():
 if l.startswith('SEARCH'):
  try:
   a=ast.literal_eval('['+l.split(' [',1)[1]);print(l.split(' [',1)[0]);print([(v[0],v[1]) for v in a]);
   for v in a:
    if '分享' in v[1] or '250' in v[1]:print(v)
  except Exception as e:print(type(e).__name__)
 elif l.startswith('COMMITS'):print(l)
