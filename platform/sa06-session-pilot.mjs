// View admission only; the bootstrapped, authenticated cabinet still owns every read and write.
// Call from validated /current restoration, never from login payloads or client preferences.
export function createSa06SessionPilot(load, changed) {
  let revision=0, bundle=null, pending=null, timer, validUntil=0;
  function clear(notify=true) {
    revision++;
    pending=null;
    clearTimeout(timer);
    validUntil=0;
    const hadBundle=bundle!==null;
    bundle=null;
    if(hadBundle&&notify)changed();
  }
  function accept(allowed, expiresAt) {
    const expires=Date.parse(expiresAt);
    if(allowed!==true || !Number.isFinite(expires) || expires<=Date.now()){clear();return;}
    validUntil=expires;
    clearTimeout(timer);
    timer=setTimeout(clear,Math.min(expires-Date.now(),2147483647));
    if(bundle||pending)return;
    const expected=revision;
    const request=Promise.resolve().then(()=>revision===expected&&Date.now()<validUntil?load():null);
    pending=request;
    void request.then(ab=>{
      if(revision!==expected||pending!==request||Date.now()>=validUntil||!ab)return;
      bundle=ab;
      changed();
    }).catch(()=>{}).finally(()=>{if(pending===request)pending=null;});
  }
  return {accept,clear,get bundle(){return Date.now()<validUntil?bundle:null;}};
}
