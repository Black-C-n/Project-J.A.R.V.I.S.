from pathlib import Path
p=Path('cove-resonance-v2/src/enhanced/writer.ts');s=p.read_text(encoding='utf-8-sig');s=s.replace("String(c.user?.userId)===uid;}", "String(c.user?.userId)===uid&&(input.action!=='reply'||String(c.parentCommentId)===p.commentId||c.beReplied?.some((r:Json)=>String(r.beRepliedCommentId??r.commentId)===p.commentId));}")
p.write_text(s,encoding='utf-8')
