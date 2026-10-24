from pathlib import Path
p=Path('cove-resonance-v2/src/enhanced/client.ts');s=p.read_text(encoding='utf-8-sig').replace('[a-zA-Z0-9/]+','[a-zA-Z0-9_/]+');p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/operations.ts');s=p.read_text(encoding='utf-8-sig').replace("add(g,'styles',{},", "add(g,'styles',{parentTagId:id.optional()},");p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/reader.ts');s=p.read_text(encoding='utf-8-sig').replace("if(key==='comments.list'&&p.kind==='event')", "if(key==='explore.artist_bio')selected={briefDesc:data.briefDesc,introduction:data.introduction};\n  else if(key==='comments.list'&&p.kind==='event')")
s=s.replace("if(selected===undefined) return", "if(key==='explore.styles'&&p.parentTagId){const find=(nodes:any[]):any=>{for(const n of nodes){if(String(n.tagId)===p.parentTagId)return n;const found=find(n.childrenTags??[]);if(found)return found;}};selected=find(selected??[])?.childrenTags;}\n  if(selected===undefined) return")
s=s.replace("const full=Array.from(plainText(selected));", "const full=Array.from(plainText(selected));if(!full.length)return {status:'UNAVAILABLE',reason:'NO_TEXT_AVAILABLE',target:p};")
p.write_text(s,encoding='utf-8')
