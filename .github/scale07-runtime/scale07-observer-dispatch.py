"""SCALE07 narrow DB observation codec. No transport, launcher, raw SQL API or issuer.

The owner supplies a private request(method,path,body,status,raw,*,until) which
enforces the live lease (including every read), exact status, Content-Type and
bounds; JSON is decoded there with unique keys, raw bytes end at EOF. The
read-back journal is private. No reply/exception belongs in CI logs.
"""
import base64
import hashlib
import ipaddress
import json
import re
import time
from copy import deepcopy
from urllib.parse import quote

PG = 'sha256:7ca836c067afa3803fd1bdfe759372265d0b1918a1cae475a16f4490034b3408'
# Exact existing argv from scale07-db-only.mjs and commandSpec('db') respectively.
INITIAL = ["psql","-X","-v","ON_ERROR_STOP=1","-At","-U","platform_tests","-d","platform_tests","-c","SELECT json_build_object('database',current_database(),'user',current_user, 'capacity',current_setting('max_connections')::int, 'superuserReserved',current_setting('superuser_reserved_connections')::int, 'reserved',current_setting('reserved_connections')::int, 'otherClientBackends',count(*) FILTER (WHERE pid<>pg_backend_pid()), 'observerBackends',count(*) FILTER (WHERE pid=pg_backend_pid() AND application_name='psql' AND datname='platform_tests' AND usename='platform_tests' AND client_addr IS NULL AND client_port=-1), 'healthBackends',count(*) FILTER (WHERE pid<>pg_backend_pid() AND application_name='pg_isready' AND datname='platform_tests' AND usename='platform_tests' AND client_addr IS NULL AND client_port=-1)) FROM pg_catalog.pg_stat_activity WHERE backend_type='client backend'"]
NORMAL = ["psql","-X","-v","ON_ERROR_STOP=1","-At","-U","platform_tests","-d","platform_tests","-c","SELECT json_build_object('database',current_database(),'user',current_user,'capacity',current_setting('max_connections')::int,'superuserReserved',current_setting('superuser_reserved_connections')::int,'reserved',current_setting('reserved_connections')::int,'otherClientBackends',(SELECT count(*) FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()))"]
BASE = '/v1.48/'
LABEL = 'com.docker.compose.'
ROLE = ('api_a','api_b','db')
SL = ('db','network','volume')
PATH = {'container':'containers/json?all=1','network':'networks','volume':'volumes'}
CASES = ('beforeA','beforeB','ordinary')


class ObservationError(RuntimeError):
    pass


def need(x):
    if not x:
        raise ObservationError('OBSERVER_UNPROVEN')


def uid(x):
    return type(x) is str and re.fullmatch('[0-9a-f]{64}',x) is not None


def pid(x):
    return type(x) is int and 0 < x <= 2**31 - 1


def wire(obj):
    return json.dumps(obj,ensure_ascii=True,separators=(',',':'),allow_nan=False)


def exact(x,y):
    # JSON object order irrelevant except in the canonical outgoing command bytes.
    return json.dumps(x,sort_keys=True,allow_nan=False)==json.dumps(y,sort_keys=True,allow_nan=False)


def millis(n):
    need(type(n) is int and 0 < n <= 5000)
    return time.monotonic()+n/1000


def body(phase):
    return dict(AttachStdin=False,AttachStdout=True,AttachStderr=True,Tty=False,
                Privileged=False,User='postgres',Cmd=list(INITIAL if phase=='dbOnly' else NORMAL))


def query(project,kind,mode):
    path=PATH[kind]
    if mode=='unfiltered':
        return path
    need(mode in ('name','label'))
    key=LABEL+'project='+project if mode=='label' else project
    return path+('&' if '?' in path else '?')+'filters='+quote(wire({mode:{key:True}}),safe='')


def decode(raw,phase):
    need(type(raw) is bytes and 9<=len(raw)<=1280)
    out=b''; i=n=0
    while i<len(raw):
        n+=1
        need(n<=32 and i+8<=len(raw) and raw[i:i+4]==b'\x01\x00\x00\x00')
        size=int.from_bytes(raw[i+4:i+8],'big');i+=8
        need(0<size<=1024-len(out) and i+size<=len(raw))
        out+=raw[i:i+size];i+=size
    need(re.fullmatch(rb'[ -~]+\n',out) and b'\\' not in out)
    keys=['database','user','capacity','superuserReserved','reserved','otherClientBackends']
    if phase=='dbOnly': keys+=['observerBackends','healthBackends']
    # json_build_object is a single flat statement with fixed keys, in order.
    entries=json.loads(out,object_pairs_hook=lambda pairs:pairs)
    need([k for k,_ in entries]==keys and out.count(b':')==len(keys))
    d=dict(entries)
    need(d['database']==d['user']=='platform_tests' and all(type(d[k]) is int for k in keys[2:]))
    need((d['capacity'],d['superuserReserved'],d['reserved'])==(100,3,0))
    other=d['otherClientBackends']
    need(0<=other<={'dbOnly':1,'beforeA':1,'beforeB':28,'ordinary':67}[phase])
    if phase=='dbOnly':need(d['observerBackends']==1 and d['healthBackends']==other)
    return out.decode('ascii')


def plan():
    rows=[]
    for kind in ('container','network','volume'):
        for mode in ('label','name','unfiltered'):
            rows.append(('list',kind,mode))
    rows.extend([('inspect',s) for s in ('image','network','volume','db')])
    rows.append(('top','db'))
    seq=[('dbOnly','records',())]
    seq.extend(('dbOnly','guardedExchange',r) for r in rows)
    for x in ('INTENT','create','CREATION_RESPONSE','before','START_INTENT','run','after','EXIT_OBSERVED'):
        seq.append(('dbOnly','persist' if x.isupper() else 'guardedExchange',(x,)))
    seq.extend(('dbOnly','guardedExchange',r) for r in rows)
    seq.append(('dbOnly','dbReceipt',()))
    seq.extend((phase,method,()) for phase in CASES[:2] for method in ('inspectDb','settings'))
    seq.append(('ordinary','inventory',()))
    pair=[('list',None),('list-names',None)]
    ordinary=pair+[('inspect','network'),('inspect','volume'),('inspect','api_a'),('top','api_a'),
                   ('inspect','api_b'),('top','api_b'),('inspect','db'),('db','db')]
    ordinary+=[('inspect',s) for s in ROLE]+pair
    seq.extend(('ordinary','execute',r) for r in ordinary)
    seq.append(('ordinary','inventory',()))
    return tuple(seq)


class Observers:
    def __init__(self,project,owned,images,request,journal):
        need(type(project) is str and re.fullmatch('tas-scale07-[a-f0-9]{24}',project))
        need(type(images) is dict and set(images)=={'runtime','db'} and images['db']==PG
             and images['runtime']!=PG and re.fullmatch('sha256:[a-f0-9]{64}',images['runtime']))
        self.project,self.owned,self.images=project,owned,images.copy()
        self._request,self._journal=request,journal
        self._steps=iter(plan());self._closed=self._busy=self._failed_stream=self._retired=False
        self._records=None;self._ids=set();self._running={};self._inventory=None;self._api={}

    def retain(self,records):
        need(not self._closed and self._records is None and set(records)=={*SL,'started'} and set(self.owned)==set(SL))
        for slot in SL:
            row=records[slot];r=row['receipt']
            need(set(row)==({'event','slot','receipt','start','end'} if slot=='network' else {'event','slot','receipt'}))
            need(row['event']=='CREATION_RESPONSE' and row['slot']==slot and exact(self.owned[slot],r))
            need(r['project']==self.project and uid(r['token']) and r['type']==('container' if slot=='db' else slot))
        n=records['network']
        need(type(n['start']) is type(n['end']) is int and 0<n['start']<=n['end']<10**19)
        self._db=self.owned['db']['id']
        s=records['started'];v=self.owned['volume']
        need(uid(self._db) and uid(self.owned['network']['id']) and self._db!=self.owned['network']['id']
             and v['name']==self.project+'_postgres-data' and self.owned['db']['service']=='db'
             and s['event']=='STARTED' and s['slot']=='db' and s['id']==self._db and pid(s['pid'])
             and type(s['startedAt']) is str and s['startedAt'] and len({self.owned[k]['token'] for k in SL})==3)
        self._running['db']=(s['pid'],s['startedAt'])
        self._records=deepcopy(records)

    def _check(self,phase):
        self._journal.check()
        exp=set(SL)
        if phase in ('beforeB','ordinary'):exp.add('api_a')
        if phase=='ordinary':exp.add('api_b')
        need(set(self.owned)==exp)
        for k,r in self.owned.items():
            if k in SL:need(exact(r,self._records[k]['receipt']))
            else:
                need(uid(r['id']) and uid(r['token']) and r['type']=='container' and r['service']==k and r['project']==self.project)
                need(exact(r,self._api.setdefault(k,deepcopy(r))))
        need(len({x['token'] for x in self.owned.values()})==len(exp))
        need(len({x['id'] for k,x in self.owned.items() if k!='volume'})==len(exp)-1)

    def _save(self,phase,entry,until):
        need(time.monotonic()<until)
        self._check(phase)
        detail=dict(entry);ev=detail.pop('event')
        self._journal.record(ev,**detail)
        self._journal.check()
        # The same checked O_EXCL journal; re-read by .check() after fsync.
        saved=json.loads(self._journal._ledger.splitlines()[-1])
        need(exact(entry,saved) and time.monotonic()<until)
        return saved

    def _event(self,phase,kind):
        detail={'event':kind,'slot':'observer','dbId':self._db}
        if kind=='INTENT':detail['commandSha256']=hashlib.sha256(wire(body(phase)).encode('ascii')).hexdigest()
        else:detail['execId']=self._exec
        if kind=='EXIT_OBSERVED':detail.update(pid=self._pid,exitCode=0)
        return detail

    def _name(self,s):
        if s=='image':return PG
        return self.owned[s]['name' if s=='volume' else 'id']

    def _packet(self,phase,step):
        k=step[0]
        if k=='list':return query(self.project,*step[1:]),None,200,False
        if k=='inspect':
            s=step[1];key=self._name(s)
            path={'volume':'volumes/'+key,'network':'networks/'+key,'image':'images/'+key+'/json'}.get(s,'containers/'+key+'/json')
            return path,None,200,False
        if k=='top':return 'containers/'+self._name(step[1])+'/top?ps_args=-eo%20pid%2Cppid%2Cargs',None,200,False
        if k=='create':return 'containers/'+self._db+'/exec',body(phase),201,False
        if k=='run':return 'exec/'+self._exec+'/start',dict(Detach=False,Tty=False),200,True
        need(k in ('before','after'))
        return 'exec/'+self._exec+'/json',None,200,False

    def _identity(self,slot,r,listed=False):
        owner=self.owned[slot]
        if slot=='volume':
            need(r['Name']==owner['name'] and r['CreatedAt']==owner['createdAt']
                and r['Mountpoint']==owner['mountpoint'] and r['Driver']=='local' and r['Scope']=='local'
                and r['Labels'][LABEL+'volume']=='postgres-data')
            labels=r['Labels']
        elif slot=='network':
            need(r['Id']==owner['id'] and r['Name']==self.project+'_default' and r['Driver']=='bridge' and r['Scope']=='local'
                and r['Labels'][LABEL+'network']=='default')
            labels=r['Labels']
        else:
            want=self.images['db' if slot=='db' else 'runtime']
            name='/'+self.project+'-'+slot+'-1'
            need(r['Id']==owner['id'])
            if listed:
                need(r['Names']==[name] and r['State']=='running' and r['ImageID']==want)
                labels=r['Labels']
            else:
                st=r['State']
                need(r['Name']==name and r['Image']==want and st['Running'] is True and st['Status']=='running'
                     and st['Paused'] is False and st['Restarting'] is False and st['Dead'] is False
                     and st['OOMKilled'] is False and r['RestartCount']==0 and pid(st['Pid'])
                     and type(st['StartedAt']) is str and st['StartedAt'])
                need(self._running.setdefault(slot,(st['Pid'],st['StartedAt']))==(st['Pid'],st['StartedAt']))
                if slot=='db':need(r['Config']['Image']=='postgres:17-alpine')
                labels=r['Config']['Labels']
            need(labels[LABEL+'service']==slot and labels[LABEL+'oneoff']=='False')
        need(labels[LABEL+'project']==self.project and labels['tas.scale07.receipt']==owner['token'])

    def _validate(self,phase,step,r):
        kind=step[0]
        if kind=='create':
            need(type(r) is dict and set(r)=={'Id'} and uid(r['Id']) and r['Id'] not in self._ids
                 and not any(rec.get('id')==r['Id'] for rec in self.owned.values()))
            self._exec=r['Id'];self._ids.add(self._exec)
        elif kind in ('before','after'):
            p=r['ProcessConfig']
            need(r['ID']==self._exec and r['ContainerID']==self._db and r['Running'] is False
                and r['OpenStdin'] is False and r['OpenStdout'] is True and r['OpenStderr'] is True
                and p['tty'] is False and p['privileged'] is False and p['user']=='postgres'
                and [p['entrypoint'],*p['arguments']]==body(phase)['Cmd'])
            if kind=='before':need(r['ExitCode'] is None and type(r['Pid']) is int and r['Pid']==0)
            else:
                need(type(r['ExitCode']) is int and r['ExitCode']==0 and pid(r['Pid'])
                     and r['Pid'] not in {x[0] for x in self._running.values()})
                self._pid=r['Pid']
        elif kind=='run':decode(r,phase)
        elif kind=='inspect':
            if step[1]=='image':
                need(r['Id']==PG and r['RepoTags']==['postgres:17-alpine'] and r['RepoDigests']==[]
                     and r['Architecture']=='amd64' and r['Os']=='linux' and not r.get('Variant'))
            else:self._identity(step[1],r)
        elif kind=='list':
            _,what,mode=step
            if what=='container':
                want={self.owned[k]['id']:k for k in (ROLE if phase=='ordinary' else ('db',))}
                need(type(r) is list and len(r)==len(want) and {x['Id'] for x in r}==set(want))
                for x in r:self._identity(want[x['Id']],x,True)
            elif what=='volume':
                need(set(r)=={'Volumes','Warnings'} and r['Warnings'] in (None,[]) and len(r['Volumes'])==1)
                self._identity('volume',r['Volumes'][0],True)
            else:
                if mode=='unfiltered':
                    need(len(r)==3 and {x['Name'] for x in r}=={'none','host',self.project+'_default'})
                    target=[x for x in r if x['Name']==self.project+'_default']
                else:target=r
                need(len(target)==1);self._identity('network',target[0],True)
        else:
            need(kind=='top' and r['Titles'] in (['PID','PPID','ARGS'],['PID','PPID','COMMAND'],['PID','PPID','CMD']))
            rows=r['Processes'];need(type(rows) is list and len(rows)==(6 if step[1]=='db' else 1))
            for row in rows:
                need(type(row) is list and len(row)==3 and all(type(x) is str and re.fullmatch('[ -~]{1,512}',x) for x in row)
                     and all(re.fullmatch('[1-9][0-9]{0,9}',p) and pid(int(p)) for p in row[:2]))
            owner=self._running[step[1]][0]
            need(sum(int(x[0])==owner for x in rows)==1)
            if step[1]!='db':
                need(rows[0][2].strip()=='dotnet /app/Platform.Api.dll')
        return r

    def _call(self,phase,step,until,q=None):
        path,payload,status,raw=self._packet(phase,step)
        method='GET' if payload is None else 'POST'
        if q is not None:
            need(exact(q,dict(method=method,path=BASE+path,body=None if payload is None else wire(payload),timeoutMs=q['timeoutMs'])))
        self._check(phase)
        need(time.monotonic()<until)
        try:
            r=self._request(method,BASE+path,payload,status,raw,until=until)
            self._check(phase)
            need(time.monotonic()<until)
            return self._validate(phase,step,r)
        except Exception:
            if raw:self._failed_stream=True
            raise

    def _observe(self,phase):
        # Serialized within one existing observer slot. No CLI, no extra SQL,
        # no repeated POST and one exit inspection even after a broken stream.
        until=millis(5000)
        def record(kind):
            self._save(phase,dict(self._event(phase,kind),phase=phase),until)
        record('INTENT')
        self._call(phase,('create',),until)
        record('CREATION_RESPONSE')
        self._call(phase,('before',),until)
        record('START_INTENT')
        try:raw=self._call(phase,('run',),until-.5)
        finally:
            self._call(phase,('after',),until)
            record('EXIT_OBSERVED')
        return decode(raw,phase)

    def _snapshot(self):
        until=millis(5000)
        # One API per receipt; no adoption of unknown containers by name.
        rows=self._call('ordinary',('list','container','unfiltered'),until)
        net=self._call('ordinary',('inspect','network'),until)
        need({x['Id'] for x in rows}==set(net['Containers']))
        ips={};endpoints=set()
        for k in ROLE:
            c=self._call('ordinary',('inspect',k),until)
            ep=c['NetworkSettings']['Networks']
            need(set(ep)=={net['Name']})
            link=ep[net['Name']];remote=net['Containers'][c['Id']]
            ip=ipaddress.IPv4Address(link['IPAddress'])
            need(any(ip in ipaddress.ip_network(cidr) for cidr in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')))
            need(link['NetworkID']==net['Id'] and uid(link['EndpointID']) and link['EndpointID']==remote['EndpointID']
                 and remote['Name']==c['Name'][1:] and remote['IPv4Address']==str(ip)+'/'+str(link['IPPrefixLen']))
            ips[k]=str(ip);endpoints.add(link['EndpointID'])
        need(len(set(ips.values()))==len(endpoints)==len({t[0] for t in self._running.values()})==3)
        q=dict(receipts=deepcopy(self.owned),images=self.images.copy(),ips=ips)
        proof=(q,endpoints)
        if self._inventory is None:self._inventory=deepcopy(proof)
        else:need(self._inventory==proof)
        return q

    def _execute(self,step,args):
        verb,slot=step
        kind=slot if slot in ('volume','network') else 'container'
        q={'project':self.project,'type':kind}
        if slot:q['resource']=self._name(slot)
        need(exact(args,[verb,q]))
        if verb=='db':return self._observe('ordinary')
        until=millis(5000)
        if verb in ('list','list-names'):
            doc=self._call('ordinary',('list','container','label' if verb=='list' else 'name'),until)
            return ''.join(x['Id']+'\n' for x in doc)
        r=self._call('ordinary',step,until)
        if verb=='inspect':return wire([r])
        return '\t'.join(r['Titles'])+'\n'+'\t'.join(r['Processes'][0])+'\n'

    def close(self):
        # Permanent retirement even if the ledger is incomplete. Never send
        # a new command, query by name, or infer exit from a closed stream.
        need(not self._retired)
        self._closed=self._retired=True
        need(not self._busy and not self._failed_stream)
        self._journal.check()
        data=self._journal._ledger
        need(type(data) is bytes and len(data)<1<<20 and (not data or data.endswith(b'\n')))
        entries=[json.loads(line) for line in data.splitlines()]
        need(all(type(r) is dict for r in entries))
        events=[r for r in entries if r.get('slot')=='observer']
        cases=('dbOnly',*CASES)
        need(len(events)==4*len(self._ids)<=4*len(cases))
        issued=set()
        for i in range(len(self._ids)):
            phase=cases[i]
            intent,created,start,exit=events[4*i:4*i+4]
            base=dict(slot='observer',dbId=self._db)
            if i:base['phase']=phase
            cmd=hashlib.sha256(wire(body(phase)).encode('ascii')).hexdigest()
            need(exact(intent,dict(base,event='INTENT',commandSha256=cmd)))
            key=created['execId']
            need(uid(key) and key in self._ids and key not in issued)
            issued.add(key)
            base['execId']=key
            need(exact(created,dict(base,event='CREATION_RESPONSE'))
                 and exact(start,dict(base,event='START_INTENT'))
                 and pid(exit['pid']) and exit['pid'] not in {r[0] for r in self._running.values()}
                 and exact(exit,dict(base,event='EXIT_OBSERVED',exitCode=0,pid=exit['pid'])))
        self._journal.check()
        need(data==self._journal._ledger and issued==self._ids)
        return True

    def dispatch(self,op,method,args):
        # No request string supplied by the worker is ever executed. The
        # protocol is consumed once and all bytes are remade from the schedule.
        if self._closed or self._busy or self._records is None:
            self._closed=True;raise ObservationError('OBSERVER_CLOSED')
        self._busy=True
        try:
            phase,m,step=next(self._steps)
            need(op==phase and method==m and type(args) is list)
            self._check(phase)
            if m=='guardedExchange':
                q,=args
                r=self._call(phase,step,millis(q['timeoutMs']),q)
                raw=step==('run',)
                return dict(status=self._packet(phase,step)[2],
                    mediaType='application/vnd.docker.raw-stream' if raw else 'application/json',
                    body=base64.b64encode(r).decode('ascii') if raw else r)
            if m=='persist':
                claim,limit=args
                record=self._event(phase,step[0])
                need(exact(claim,record))
                return self._save(phase,record,millis(limit))
            if m=='execute':return self._execute(step,args)
            need(not args and not self._failed_stream)
            if m=='records':
                records=deepcopy(self._records)
                for k in ('start','end'):records['network'][k]=str(records['network'][k])
                return records
            if m=='dbReceipt':return dict(self.owned['db'])
            if m=='inspectDb':return self._call(phase,('inspect','db'),millis(5000))
            if m=='settings':return self._observe(phase)
            need(m=='inventory');return self._snapshot()
        except Exception:
            # The caller may perform only the pending final exit GET/record
            # and second read-only census on a lost raw stream. Never resume.
            if not (self._failed_stream and op=='dbOnly' and method=='guardedExchange' and
                    'step' in locals() and step==('run',)):
                self._closed=True
            raise ObservationError('OBSERVER_UNPROVEN') from None
        finally:
            self._busy=False
