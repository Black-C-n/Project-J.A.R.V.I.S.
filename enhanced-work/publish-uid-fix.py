from pathlib import Path
p=Path('cove-resonance-v2/src/enhanced/client.ts');s=p.read_text(encoding='utf-8');s=s.replace('  async call(route:', '''  withIdentity(uid: string): EnhancedClient {
    if(!/^\\d{1,30}$/.test(uid)) throw new EnhancedError('INVALID_VERIFIED_UID');
    // Scope this verified identity to a new client; never mutate the legacy session.
    const cookie=this.cookie.split(';').filter(v=>!/^\\s*(uid|userId)=/.test(v)).join(';');
    return new EnhancedClient(cookie+'; uid='+uid,this.base,this.transport);
  }
  async call(route:''');p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/writer.ts');s=p.read_text(encoding='utf-8').replace('const response=await this.client.call(route,q);','const response=await this.client.withIdentity(uid).call(route,q);');p.write_text(s,encoding='utf-8')
