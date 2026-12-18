'use strict';
// Run inside the browser fixture against a single PC's fresh stats snapshot.
// The return value contains only types, protocol and integers. Stats IDs, URLs,
// candidate addresses, transport secrets and peer names are never returned.
function makeSelectedRelayGate({turnUrl}) {
  if (typeof turnUrl !== 'string' || turnUrl !== 'turns:turn.tas.test:443?transport=tcp' )
    throw new Error('TURN_TEST_CONFIGURATION');
  const keys=['inboundAudio','inboundVideo','outboundAudio','outboundVideo'];
  const samples=new Map();
  const pcSerial=new WeakMap();
  let nextSerial=0;
  let pairEpochsChanged=0;
  let discontinuity=false;
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  function sample(raw) {
    // The test adapter obtains streamId from the real active receiver's or
    // sender's getStats(), not an arbitrary PC-wide RTP item or SDP text.
    const { pc,report,streamId,key,renderedFrames=0 }=raw??{};
    if (!keys.includes(key)||!pc||typeof pc!=='object'||!report||typeof report.get!=='function'||
        typeof streamId!=='string') return null;
    const inbound=key.startsWith('inbound');
    const audio=key.endsWith('Audio');
    const track=report.get(streamId);
    if (!track||track.type!==(inbound?'inbound-rtp':'outbound-rtp')||
        track.kind!==(audio?'audio':'video'))return null;
    const transport=report.get(track.transportId);
    if (transport?.type!=='transport'||transport.dtlsState!=='connected'||
        typeof transport.selectedCandidatePairId!=='string')return null;
    const pair=report.get(transport.selectedCandidatePairId);
    if (pair?.type!=='candidate-pair'||pair.state!=='succeeded'||pair.nominated===false||
        typeof pair.localCandidateId!=='string'||typeof pair.remoteCandidateId!=='string')return null;
    const local=report.get(pair.localCandidateId);
    const remote=report.get(pair.remoteCandidateId);
    if (local?.type!=='local-candidate'||local.candidateType!=='relay'||local.protocol!=='udp'||
        local.relayProtocol!=='tls'||(local.url!==undefined&&local.url!==turnUrl)||
        remote?.type!=='remote-candidate')return null;
    const rtpPackets=inbound?track.packetsReceived:track.packetsSent;
    const rtpBytes=inbound?track.bytesReceived:track.bytesSent;
    const pairBytes=inbound?pair.bytesReceived:pair.bytesSent;
    const mediaUnits=audio?(inbound?track.totalSamplesReceived:0):(inbound?track.framesDecoded:track.framesEncoded);
    const rendered=inbound&&!audio?renderedFrames:0;
    if (![rtpPackets,rtpBytes,pairBytes,mediaUnits,rendered].every(count))return null;
    if (!pcSerial.has(pc))pcSerial.set(pc,++nextSerial);
    // Private continuity fingerprint. Only equality is used; none of it leaves the browser.
    const epoch=JSON.stringify([pcSerial.get(pc),track.id,transport.id,pair.id,local.id,remote.id]);
    return {epoch,rtpPackets,rtpBytes,pairBytes,mediaUnits,rendered};
  }
  function observe(raw) {
    const key=raw?.key;
    if(!keys.includes(key))return;
    const now=sample(raw);
    const record=samples.get(key);
    if (!now) {
      // A transport disappearing or ceasing to select relay means the current
      // baseline cannot be combined with any later epoch's media counters.
      if(record?.last){discontinuity=true;samples.delete(key);}
      return;
    }
    if (!record){samples.set(key,{start:now,last:now});return;}
    if(record.last.epoch!==now.epoch){
      pairEpochsChanged++;
      samples.set(key,{start:now,last:now});return;
    }
    const names=['rtpPackets','rtpBytes','pairBytes','mediaUnits','rendered'];
    if(names.some(k=>now[k]<record.last[k])){
      discontinuity=true;
      samples.set(key,{start:now,last:now});return;
    }
    record.last=now;
  }
  function verdict() {
    const counters={};
    for (const key of keys) {
      const row=samples.get(key);
      if(!row)return null;
      const {start,last}=row;
      const safe={rtpPackets:last.rtpPackets-start.rtpPackets,
        rtpBytes:last.rtpBytes-start.rtpBytes,pairBytes:last.pairBytes-start.pairBytes,
        mediaUnits:last.mediaUnits-start.mediaUnits,renderedFrames:last.rendered-start.rendered};
      if(safe.rtpPackets<5||safe.rtpBytes<1||safe.pairBytes<1||
          (key==='inboundAudio'&&safe.mediaUnits<1)||
          (key.endsWith('Video')&&safe.mediaUnits<4)||
          (key==='inboundVideo'&&safe.renderedFrames<4))return null;
      counters[key]=safe;
    }
    return {candidateType:'relay',protocol:'udp',relayProtocol:'tls',
      pairProgress:pairEpochsChanged>0?'changed_then_stable':discontinuity?'revalidated_stable':'stable',
      pairEpochsChanged,counters};
  }
  function resetWindow() {
    // All four baselines are sampled by the same browser tick before this.
    for(const entry of samples.values())entry.start=entry.last;
    return keys.every(key=>samples.has(key));
  }
  return {observe,verdict,resetWindow};
}
module.exports={makeSelectedRelayGate};
