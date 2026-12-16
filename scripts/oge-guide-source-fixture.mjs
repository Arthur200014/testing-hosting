// Restore the public HTML shell's authored module tags in the source-level
// regression fixture. That suite intercepts the separate module requests to
// inject a private RTDB and GAS simulator and to force network import errors.
// The shipped package itself is tested separately by the file:// runners.
export function unpackGuideFixture(html) {
  const pattern=/<!-- OGE-STANDALONE:(CSS|RUNTIME|PRELOAD):BEGIN ([A-Za-z0-9+/=]+) -->[\s\S]*?<!-- OGE-STANDALONE:\1:END -->/g;
  const seen=new Set();
  const unpacked=html.replace(pattern,(_,section,tag)=>{
    if(seen.has(section))throw new Error('Duplicate guide bundle section: '+section);
    seen.add(section);
    return Buffer.from(tag,'base64').toString('utf8');
  });
  if(unpacked.includes('<!-- OGE-STANDALONE:')||(seen.size&&(!seen.has('CSS')||!seen.has('RUNTIME'))))
    throw new Error('Invalid standalone guide markers');
  return unpacked;
}
