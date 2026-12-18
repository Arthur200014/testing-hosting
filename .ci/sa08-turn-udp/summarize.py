"""Publish only the isolated TURN/TLS counters after the launcher certifies cleanup."""
import json, os, stat, sys
from pathlib import Path

ROLES=("teacher","pupil")
STREAMS=("inboundAudio","inboundVideo","outboundAudio","outboundVideo")
FIELDS=("rtpPackets","rtpBytes","pairBytes","mediaUnits","renderedFrames")
KINDS=("stable","changed_then_stable","revalidated_stable")
def require(value):
    if not value:
        raise ValueError()
def keys(o, names):
    return isinstance(o,dict) and set(o)==set(names)
def integer(x):
    return type(x) is int and 0<=x<1_000_000_000
def unique(pairs):
    out={}
    for k,v in pairs:
        require(k not in out)
        out[k]=v
    return out
def validate(source):
    require(source.is_absolute())
    parent=source.parent.lstat()
    require(stat.S_ISDIR(parent.st_mode) and parent.st_uid==os.getuid() and stat.S_IMODE(parent.st_mode)==0o700)
    info=source.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_uid==os.getuid() and stat.S_IMODE(info.st_mode)==0o600 and 0<info.st_size<=8192)
    result=json.loads(source.read_text(),object_pairs_hook=unique)
    require(keys(result,("status","namespaces","commonWindow",*ROLES)))
    require(result["status"]=="BOTH_RELAY_TLS" and type(result["namespaces"]) is int and result["namespaces"]==2 and result["commonWindow"] is True)
    for role in ROLES:
        credit=result[role]
        require(keys(credit,("candidateType","protocol","relayProtocol","pairProgress","pairEpochsChanged","counters")))
        require(credit["candidateType"]=="relay" and credit["protocol"]=="udp" and credit["relayProtocol"]=="tls")
        require(credit["pairProgress"] in KINDS and integer(credit["pairEpochsChanged"]))
        require((credit["pairEpochsChanged"]>0)==(credit["pairProgress"]=="changed_then_stable"))
        require(keys(credit["counters"],STREAMS))
        for key in STREAMS:
            row=credit["counters"][key]
            require(keys(row,FIELDS) and all(integer(row[x]) for x in FIELDS))
            require(row["rtpPackets"]>=5 and row["rtpBytes"]>0 and row["pairBytes"]>0)
            if key.endswith("Video"):
                require(row["mediaUnits"]>=4)
            if key=="inboundAudio":
                require(row["mediaUnits"]>=1)
            if key=="inboundVideo":
                require(row["renderedFrames"]>=4)
    return {"status":"PASS_ISOLATED_TURN_TLS","transport":"turn_tls_tcp_443","contexts":2,"namespaceCleanup":True,
            "commonWindow":True,**{role:result[role] for role in ROLES}}
if __name__=="__main__":
    try:
        require(len(sys.argv)==2)
        print(json.dumps(validate(Path(sys.argv[1])),separators=(",",":")))
    except (OSError,ValueError,TypeError,KeyError):
        print('{"status":"NOT_CONFIRMED","stage":"SAFE_EVIDENCE"}')
        sys.exit(1)
