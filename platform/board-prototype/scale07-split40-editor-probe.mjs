// Text transforms for the disposable, same-source Split40 editor copy only.
// Keep exact revision/sequence relationships; never capture point coordinates,
// serialized payload, auth/session fields, or alter any timer/schedule decision.
export function instrumentSplit40Editor(sourceText){
  if(typeof sourceText!=='string')throw Error('EDITOR_PROBE_SOURCE');
  const pairs=[
    ["  const publishPending=new Set();",
     "  const publishPending=new Set();\n  let probeWakeId=0,probeInputId=0;\n  const probeFrames=new WeakMap();\n  const probeInput=event=>{\n    if(!testTraceEnabled)return null;\n    const linked=globalThis.__SPLIT40_INPUT_LINKS?.get(event);\n    return linked??{id:'editor-'+(++probeInputId),at:Date.now(),phase:event.type};\n  };\n  const probeInputFields=input=>({input:input?.id??null,inputAt:input?.at??null,inputPhase:input?.phase??null});"],
    ["      trace('scheduler',local.id,null,{ms:overdue,pending:publishPending.size,mode:'input'});\n      void publishTick();",
     "      const wake=++probeWakeId;\n      trace('scheduler',local.id,null,{ms:overdue,pending:publishPending.size,mode:'input',wake,phase:'scheduler'});\n      void publishTick(wake);"],
    ["      trace('scheduler',local?.id??null,null,{ms:Math.max(0,performance.now()-due),pending:publishPending.size,mode:'timer'});\n      publishTick();",
     "      const wake=++probeWakeId;\n      trace('scheduler',local?.id??null,null,{ms:Math.max(0,performance.now()-due),pending:publishPending.size,mode:'timer',wake,phase:'scheduler'});\n      publishTick(wake);"],
    ["  function sample(event){", "  function sample(event,input){"] ,
    ["      if(last!==local.points.at(-1)){local.revision++;local.sampleAt=performance.now();trace('sample',local.id,null,{revision:local.revision});return true;}",
     "      if(last!==local.points.at(-1)){local.revision++;local.sampleAt=performance.now();local.probeInput=input;trace('sample',local.id,null,{revision:local.revision,phase:'sample',...probeInputFields(input)});return true;}"],
    ["    trace('strokeStart',local.id,null,{publisherReady:publisher.connected&&pubToken===permitSource().token});\n    rememberOwn(local.id);sample(event);",
     "    const input=probeInput(event);\n    trace('strokeStart',local.id,null,{publisherReady:publisher.connected&&pubToken===permitSource().token,phase:'strokeStart',...probeInputFields(input)});\n    rememberOwn(local.id);sample(event,input);"],
    ["    for(const event of e.getCoalescedEvents?.()??[e])if(sample(event))changed=true;\n    if(sample(e))changed=true;",
     "    const input=probeInput(e);\n    for(const event of e.getCoalescedEvents?.()??[e])if(sample(event,input))changed=true;\n    if(sample(e,input))changed=true;"],
    ["        trace('dom',row.id.split('/').at(-1),row.sequence,{rafWaitMs:paintStart-queuedAt,domMs:performance.now()-paintStart});",
     "        if(testTraceEnabled)globalThis.__SPLIT40_DOM_LINKS?.set(entry.path,{stroke:row.id.split('/').at(-1),sequence:row.sequence,at:Date.now()});\n        trace('dom',row.id.split('/').at(-1),row.sequence,{phase:'dom',rafWaitMs:paintStart-queuedAt,domMs:performance.now()-paintStart});"],
    ["  async function encode(scope){", "  async function encode(scope,wake=null){"] ,
    ["    const revision=stroke.revision,encodeStart=performance.now(),sampleAt=stroke.sampleAt;\n    if(stroke.encoded?.revision===revision&&stroke.encoded.elementId===elementId)return stroke.encoded.frame;",
     "    const revision=stroke.revision,encodeStart=performance.now(),sampleAt=stroke.sampleAt;\n    const startedAt=Date.now(),input=stroke.probeInput;\n    if(stroke.encoded?.revision===revision&&stroke.encoded.elementId===elementId){\n      const frame=stroke.encoded.frame,encodedWake=probeFrames.get(frame)?.wake??null;\n      trace('encode',stroke.id,frame.sequence,{revision,wake,encodedWake,startedAt,cached:true,phase:'encode',...probeInputFields(input)});\n      return frame;\n    }"],
    ["    stroke.encoded={revision,elementId,frame};\n    trace('encode',stroke.id,sequence,{ms:performance.now()-encodeStart,sampleToEncodeMs:Number.isFinite(sampleAt)?encodeStart-sampleAt:null});",
     "    stroke.encoded={revision,elementId,frame};\n    if(testTraceEnabled)probeFrames.set(frame,{revision,input,wake});\n    trace('encode',stroke.id,sequence,{revision,wake,encodedWake:wake,startedAt,cached:false,phase:'encode',...probeInputFields(input),ms:performance.now()-encodeStart,sampleToEncodeMs:Number.isFinite(sampleAt)?encodeStart-sampleAt:null});"],
    ["  async function publishTick(){", "  async function publishTick(wake){"] ,
    ["      const update=await encode(scope);", "      const update=await encode(scope,wake);"] ,
    ["      trace('dispatch',update?.strokeId??null,update?.sequence??null,{pending:publishPending.size,revision:local?.encoded?.frame===update?local.encoded.revision:null,lease:!!update&&update===lastPublished});",
     "      const recorded=update?probeFrames.get(update):null;\n      trace('dispatch',update?.strokeId??null,update?.sequence??null,{pending:publishPending.size,revision:recorded?.revision??null,wake,encodedWake:recorded?.wake??null,cached:!!recorded&&recorded.wake!==wake,phase:'dispatch',...probeInputFields(recorded?.input),lease:!!update&&update===lastPublished});"]
  ];
  let result=sourceText;
  for(const [index,[before,after]] of pairs.entries()){
    const at=result.indexOf(before);
    if(at<0||result.indexOf(before,at+before.length)!==-1)throw Error('EDITOR_PROBE_ANCHOR_'+index);
    result=result.slice(0,at)+after+result.slice(at+before.length);
  }
  return result;
}
