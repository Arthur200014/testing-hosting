// Pure offline plan check, not a live configuration reader or a startup gate.
// Each call describes ONE permitted simultaneous-process phase, with disjoint
// declared allocations. Ordinals are synthetic inventory keys, never pool names.
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const positive=v=>integer(v)&&v>0;
const limit=BigInt(Number.MAX_SAFE_INTEGER);
const keys=(v,expected)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const list=v=>Array.isArray(v)&&v.length<=256;
const need=(ok,code)=>{if(!ok)throw Error(code);};
const safe=v=>{need(v>=-limit&&v<=limit,'arithmetic-overflow');return Number(v);};

// The caller must independently verify completeness, identity and disjointness
// against the deployment inventory. Unique ordinals detect repeated declared
// allocations; no pure arithmetic function can detect an undisclosed alias.
export function checkConnectionBudgetPlan(plan){
  const out={schema:1,status:'REJECTED',scope:'DECLARED_SINGLE_PHASE_ONLY',
    topologyVerification:'NOT_PERFORMED',runtimeConfiguration:'NOT_EVALUATED',
    capacityAcceptance:'NOT_EVALUATED'};
  try{
    need(keys(plan,['capacity','superuserReserved','reserved','safetyMargin','processGroups','nonPool','otherClients']),'invalid-plan-fields');
    const {capacity,superuserReserved,reserved,safetyMargin,processGroups,nonPool,otherClients}=plan;
    need(positive(capacity)&&[superuserReserved,reserved,safetyMargin].every(integer),'invalid-capacity-reserve-or-margin');
    const C=BigInt(capacity),R=BigInt(superuserReserved)+BigInt(reserved),H=BigInt(safetyMargin);
    need(R<C,'invalid-reserve-total');
    need(list(processGroups),'invalid-process-groups');
    const processSlots=new Set(),allocationSlots=new Set();
    function allocate(id){
      need(positive(id),'invalid-allocation-ordinal');
      need(!allocationSlots.has(id),'duplicate-consumer-allocation');
      allocationSlots.add(id);
    }
    let poolTotal=0n,processCount=0n,poolCount=0n;
    for(const g of processGroups){
      need(keys(g,['processCount','processSlots','pools']),'invalid-process-group-fields');
      need(positive(g.processCount)&&list(g.processSlots)&&g.processSlots.length===g.processCount,'process-count-mismatch');
      for(const id of g.processSlots){
        need(positive(id),'invalid-process-ordinal');
        need(!processSlots.has(id),'duplicate-process-slot');processSlots.add(id);
      }
      need(list(g.pools)&&g.pools.length>0,'missing-independent-pools');
      processCount+=BigInt(g.processCount);
      for(const p of g.pools){
        need(keys(p,['allocation','maxConnections'])&&positive(p.maxConnections),'invalid-pool-ceiling');
        allocate(p.allocation);
        // Each declared pool is independent in EACH process of its group.
        poolTotal+=BigInt(p.maxConnections)*BigInt(g.processCount);
        poolCount+=BigInt(g.processCount);
      }
    }
    function otherTotal(section){
      need(keys(section,['maxConnections','allocations'])&&integer(section.maxConnections)&&list(section.allocations),'invalid-client-allocation-fields');
      let sum=0n;
      for(const a of section.allocations){
        need(keys(a,['allocation','maxConnections'])&&integer(a.maxConnections),'invalid-client-ceiling');
        allocate(a.allocation);sum+=BigInt(a.maxConnections);
      }
      need(sum===BigInt(section.maxConnections),'client-total-mismatch');
      return sum;
    }
    // Explicit maxConnections=0 and allocations=[] are a declared zero,
    // never a default. Totals are reconciled, not counted a second time.
    const U=otherTotal(nonPool),O=otherTotal(otherClients);
    const ordinary=C-R,upper=ordinary-U-O-H,allocated=poolTotal+U+O+H;
    Object.assign(out,{capacity,superuserReserved,reserved,safetyMargin,
      ordinarySlots:safe(ordinary),processCount:safe(processCount),
      declaredIndependentPoolInstances:safe(poolCount),
      aggregatePoolCeiling:safe(poolTotal),nonPoolMax:safe(U),otherClientMax:safe(O),
      poolUpperBound:safe(upper),allocatedOrdinarySlots:safe(allocated),
      remainingOrdinarySlots:safe(ordinary-allocated)});
    need(allocated<=ordinary,'reserve-budget-exceeded');
    out.status='PASS_DECLARED_BUDGET_PLAN';
  }catch(e){
    // No original values, labels, secrets or exception strings outside the
    // fixed internal reason vocabulary. This does not read any environment.
    out.reason=REASONS.has(e?.message)?e.message:'invalid-plan';
  }
  return out;
}
const REASONS=new Set(['invalid-plan-fields','invalid-capacity-reserve-or-margin','invalid-reserve-total',
  'invalid-process-groups','invalid-process-group-fields','process-count-mismatch','invalid-process-ordinal',
  'duplicate-process-slot','missing-independent-pools','invalid-pool-ceiling','invalid-allocation-ordinal',
  'duplicate-consumer-allocation','invalid-client-allocation-fields','invalid-client-ceiling','client-total-mismatch',
  'arithmetic-overflow','reserve-budget-exceeded']);
