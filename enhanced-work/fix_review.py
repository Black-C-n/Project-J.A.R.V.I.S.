from pathlib import Path
p=Path('cove-resonance-v2/src/enhanced/operations.ts');s=p.read_text(encoding='utf-8-sig').replace("'/comment/new','data.comments'", "'/comment/new','data.comments|comments'");p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/reader.ts');s=p.read_text(encoding='utf-8-sig').replace("if(key==='explore.lyrics')selected=", "if(key==='comments.list'&&p.kind==='event')selected=p.sort==='hot'?(data.hotComments??data.comments):data.comments;\n  else if(key==='explore.lyrics')selected=");p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/writer.ts');s=p.read_text(encoding='utf-8-sig').replace("route=input.action==='comment_like'?'/comment/like':'/comment';", "route=input.action==='comment_like'?'/comment/like':input.action==='reply'?'/comment/reply':'/comment/add';")
s=s.replace("if(String(before?.creator?.userId)!==uid)", "if(before?.specialType!==undefined&&before.specialType!==0)throw new Error('SYSTEM_PLAYLIST_PROTECTED');\n    if(String(before?.creator?.userId)!==uid)")
p.write_text(s,encoding='utf-8')
