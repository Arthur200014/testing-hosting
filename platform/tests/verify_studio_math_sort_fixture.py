"""Verify every reviewed sorting card against immutable repository math.

No external algebra library, live bank, network, or eval. Parse the limited
pinned TeX arithmetic grammar into Python AST and evaluate exact Fractions.
Solve the actual polynomial equations and inequalities; independently derive
the mathematical basket sets and compare the source bank's original answer.
The sealed definition hashes bind reviewed remedial question wording.
"""
import ast
from fractions import Fraction
import hashlib
import json
from math import isqrt
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "platform/tests/Platform.Api.IntegrationTests/Fixtures/studio-math-sort.json"
PIN = "e2acdf47a60693986f86736c5065ab903a517bf3"
REVIEWED = {
    "solution-shapes": "36c6b0d589253e7f3510b0a6f1925ab5548112dbedb09b359df9e69cd6f6fe65",
    "power-structures": "c114d53aea29d4b5f5fdd2259326ace7db9812432b0b31c6dd521bed89513413",
    "equation-methods": "2850ce07f800d9cff85c18db20ec3b8cbc55465ee51e9d778bbb2e22b17dae44",
}


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True)


def load_pinned(ref):
    path = f'{PIN}:{ref["path"]}'
    assert git("rev-parse", path).strip() == ref["blob"]
    return json.loads(git("show", path))


def group(s, start):
    assert s[start] == "{"
    depth = 1
    for i in range(start+1, len(s)):
        if s[i] == "{":
            depth += 1
        elif s[i] == "}":
            depth -= 1
            if depth == 0:
                return s[start+1:i], i+1
    raise AssertionError("unclosed TeX group")


def fractions(s):
    while r"\frac" in s:
        i = s.index(r"\frac")
        top, j = group(s, i+5)
        bottom, k = group(s, j)
        s = s[:i] + "((" + fractions(top) + ")/(" + fractions(bottom) + "))" + s[k:]
    return s


def tree(tex):
    s = re.sub(r"\s+", "", tex.replace("{,}", ".").replace(r"\,", ""))
    s = s.replace(r"\left", "").replace(r"\right", "").replace(r"\cdot", "*").replace(":", "/")
    s = fractions(s).replace("^", "**").replace("{", "(").replace("}", ")")
    s = re.sub(r"(?<=\d)(?=[ax])|(?<=[\dax)])(?=\()|(?<=\))(?=[ax\d])", "*", s)
    assert re.fullmatch(r"[0-9ax.()+*/-]+", s), (tex, s, "unsupported exact fixture expression")
    return ast.parse(s, mode="eval").body


def constant(node):
    assert isinstance(node, ast.Constant) and type(node.value) in (int, float)
    return Fraction(str(node.value))


def exact(node, variables):
    if isinstance(node, ast.Constant):
        return constant(node)
    if isinstance(node, ast.Name):
        return variables[node.id]
    if isinstance(node, ast.UnaryOp):
        value = exact(node.operand, variables)
        assert isinstance(node.op, (ast.UAdd, ast.USub))
        return value if isinstance(node.op, ast.UAdd) else -value
    assert isinstance(node, ast.BinOp)
    a, b = exact(node.left, variables), exact(node.right, variables)
    if isinstance(node.op, ast.Add): return a+b
    if isinstance(node.op, ast.Sub): return a-b
    if isinstance(node.op, ast.Mult): return a*b
    if isinstance(node.op, ast.Div): return a/b
    if isinstance(node.op, ast.Pow):
        assert b.denominator == 1 and abs(b) <= 100
        return a**int(b)
    raise AssertionError("unsupported operation")


def add(a, b, factor=1):
    out = dict(a)
    for k, v in b.items():
        out[k] = out.get(k, Fraction(0)) + factor*v
    return {k:v for k,v in out.items() if v}


def multiply(a,b):
    out = {}
    for i,x in a.items():
        for j,y in b.items():
            out[i+j] = out.get(i+j,Fraction(0)) + x*y
    return {k:v for k,v in out.items() if v}


def poly(node):
    if isinstance(node, ast.Constant):
        v=constant(node)
        return {0:v} if v else {}
    if isinstance(node, ast.Name):
        assert node.id=="x"
        return {1:Fraction(1)}
    if isinstance(node, ast.UnaryOp):
        p=poly(node.operand)
        assert isinstance(node.op,(ast.UAdd,ast.USub))
        return p if isinstance(node.op,ast.UAdd) else {k:-v for k,v in p.items()}
    assert isinstance(node,ast.BinOp)
    a=poly(node.left)
    if isinstance(node.op,ast.Pow):
        n=exact(node.right,{})
        assert n.denominator==1 and 0<=n<=2
        out={0:Fraction(1)}
        for _ in range(int(n)):out=multiply(out,a)
        return out
    b=poly(node.right)
    if isinstance(node.op,ast.Add):return add(a,b)
    if isinstance(node.op,ast.Sub):return add(a,b,-1)
    if isinstance(node.op,ast.Mult):return multiply(a,b)
    raise AssertionError("unsupported polynomial operation")


def roots(p):
    degree=max(p,default=0)
    if degree==0:return []
    if degree==1:return [-p.get(0,0)/p[1]]
    assert degree==2
    a,b,c=p[2],p.get(1,Fraction(0)),p.get(0,Fraction(0))
    discr=b*b-4*a*c
    if discr<0:return []
    n,d=isqrt(discr.numerator),isqrt(discr.denominator)
    assert n*n==discr.numerator and d*d==discr.denominator,"fixture roots must be rational"
    q=Fraction(n,d)
    return sorted({(-b-q)/(2*a),(-b+q)/(2*a)})


def mathparts(statement):
    parts=re.findall(r"\$([^$]+)\$",statement)
    assert parts
    return parts


def relations(statement, equation=False):
    body=mathparts(statement)[0].replace(r"\left","").replace(r"\right","").replace(r"\ge",">=").replace(r"\le","<=")
    body=body.replace(r"\begin{cases}","").replace(r"\end{cases}","")
    raw=body.split(r"\\")
    output=[]
    for s in raw:
        parts=re.split(r"(>=|<=|>|<|=)",s)
        assert len(parts) in (3,5) and (not equation or len(parts)==3)
        for i in range(0,len(parts)-2,2):
            left,rel,right=parts[i:i+3]
            assert (rel=="=")==equation
            output.append((add(poly(tree(left)),poly(tree(right)),-1),rel))
    return output


def satisfies(p,rel,x):
    val=sum(v*x**k for k,v in p.items())
    return {"<":val<0,">":val>0,"<=":val<=0,">=":val>=0,"=":val==0}[rel]


def solve_relations(rels):
    points=sorted(set(r for p,_ in rels for r in roots(p)))
    bounds=[None,*points,None]
    pieces=[]
    valid=lambda x:all(satisfies(p,rel,x) for p,rel in rels)
    for lo,hi in zip(bounds,bounds[1:]):
        sample=0 if lo is None and hi is None else hi-1 if lo is None else lo+1 if hi is None else (lo+hi)/2
        if valid(sample):pieces.append((lo,hi,False,False))
        if hi is not None and valid(hi):pieces.append((hi,hi,True,True))
    merged=[]
    for piece in pieces:
        if merged and merged[-1][1] is not None and merged[-1][1]==piece[0] and (merged[-1][3] or piece[2]):
            prev=merged.pop();merged.append((prev[0],piece[1],prev[2],piece[3]))
        else:merged.append(piece)
    return merged


def solution(statement):
    return solve_relations(relations(statement))


def interval_choice(text):
    text=re.sub(r"\s+","",text.replace("$","").replace(r"\,","").replace("{,}","."))
    if text=="нетрешений":return []
    if text==r"\mathbbR":return [(None,None,False,False)]
    pieces=[]
    for part in text.split(r"\cup"):
        assert part[0] in "([" and part[-1] in ")]"
        lo,hi=part[1:-1].split(";")
        left=None if lo==r"-\infty" else Fraction(lo)
        right=None if hi==r"+\infty" else Fraction(hi)
        pieces.append((left,right,part[0]=="[",part[-1]=="]"))
    return pieces


def shape_bucket(pieces):
    if not pieces:return "empty"
    if len(pieces)==1:
        lo,hi,*_=pieces[0]
        if lo is None and hi is not None:return "left"
        if hi is None and lo is not None:return "right"
        if lo is not None and hi is not None:return "bounded"
    if len(pieces)==2 and pieces[0][0] is None and pieces[1][1] is None and pieces[0][1] is not None and pieces[1][0] is not None:return "outside"
    raise AssertionError(("unsupported fixture solution shape",pieces))


def single_base(node):
    if isinstance(node,ast.Constant):return ("number",constant(node))
    if isinstance(node,ast.Name):return ("variable",node.id)
    if isinstance(node,ast.BinOp):
        if isinstance(node.op,ast.Pow):return single_base(node.left)
        if isinstance(node.op,(ast.Mult,ast.Div)):
            a,b=single_base(node.left),single_base(node.right)
            if a is not None and a==b:return a
    return None


def power_categories(statement):
    parts=mathparts(statement)
    t=tree(parts[0])
    found=set()
    for node in ast.walk(t):
        if not isinstance(node,ast.BinOp):continue
        if isinstance(node.op,ast.Pow) and isinstance(node.left,ast.BinOp) and isinstance(node.left.op,ast.Pow):found.add("nested")
        if isinstance(node.op,(ast.Mult,ast.Div)):
            a,b=single_base(node.left),single_base(node.right)
            if a is not None and a==b:found.add("product" if isinstance(node.op,ast.Mult) else "quotient")
    variables={}
    if len(parts)>1:
        name,value=parts[1].split("=")
        assert name.strip()=="a"
        variables["a"]=Fraction(value)
    return found,exact(t,variables)


def equation_categories(statement):
    [(p,rel)]=relations(statement,equation=True)
    assert rel=="="
    rs=roots(p)
    degree=max(p,default=0)
    if degree==1:
        methods={"linear"}
    else:
        assert degree==2 and rs
        methods={"discriminant","factor"} # rational roots imply a rational linear factorization
        if p.get(1,0)==0:methods.add("square")
    if len(rs)==1:answer=rs[0]
    elif "меньший" in statement:answer=rs[0]
    elif "больший" in statement:answer=rs[-1]
    else:raise AssertionError("source asks which root?")
    return methods,answer


def chosen_label(rule):
    correction=rule["correction"]
    return next(c["label"] for c in correction["choices"] if c["id"]==correction["correctChoiceId"])


def correction_solution(label):
    if ";" in label:return interval_choice(label)
    pieces=[]
    for part in mathparts(label):
        pieces.extend(solution("$"+part+"$"))
    return pieces


def exponent(node):
    """Effective exponent of the one common base in this authored deck."""
    if isinstance(node,(ast.Constant,ast.Name)):return Fraction(1)
    assert isinstance(node,ast.BinOp)
    if isinstance(node.op,ast.Pow):return exponent(node.left)*exact(node.right,{})
    a,b=exponent(node.left),exponent(node.right)
    if isinstance(node.op,ast.Mult):return a+b
    if isinstance(node.op,ast.Div):return a-b
    raise AssertionError("not a same-base power expression")


def numeric_label(label):
    return Fraction(label.strip("$").replace("{,}",".").replace(",","."))


def verify_correction(task,statement,rule):
    """Check all authored remedial answer keys alongside the original tasks.

    Qualitative wording is sealed by the reviewed hash; the answer values,
    intermediate expressions, solution sets and method statements here are
    checked independently with the same exact arithmetic primitives.
    """
    label=chosen_label(rule)
    if task.startswith("OGE-13."):
        actual=solution(statement)
        if task=="OGE-13.2.7":
            assert not actual and label=="Нет",task
        elif task=="OGE-13.4":
            [(p,_rel)]=relations(statement)
            assert correction_solution(label)==solve_relations([(p,">")]),task
        else:
            assert correction_solution(label)==actual,(task,label,actual)
    elif task.startswith("OGE-8."):
        t=tree(mathparts(statement)[0])
        if task in {"OGE-8.1","OGE-8.5","OGE-8.23"}:
            [nested]=[n for n in ast.walk(t) if isinstance(n,ast.BinOp)
                      and isinstance(n.op,ast.Pow) and isinstance(n.left,ast.BinOp)
                      and isinstance(n.left.op,ast.Pow)]
            assert numeric_label(label)==exponent(nested),task
        elif task=="OGE-8.4":
            categories,_=power_categories(statement)
            assert categories=={"product","quotient"} and isinstance(t.op,ast.Div)
            assert exponent(t.right)==13 and label=="В числителе складываются, затем вычитается 13",task
        else:
            assert numeric_label(label)==exponent(t),task
    else:
        [(p,_rel)]=relations(statement,equation=True)
        rs=roots(p)
        if task=="OGE-9.1":
            assert relations(label,equation=True)[0][0]==p,task
        elif task=="OGE-9.4":
            assert numeric_label(label)==rs[0]+2,task
        elif task=="OGE-9.7":
            left=mathparts(statement)[0].split("=")[0]
            assert poly(tree(mathparts(label)[0]))==poly(tree(left)),task
        elif task in {"OGE-9.8","OGE-9.10"}:
            assert poly(tree(mathparts(label)[0]))==p,task
        elif task=="OGE-9.11":
            assert sorted(Fraction(x) for x in re.findall(r"-?\d+",label))==rs,task
        elif task in {"OGE-9.13","OGE-9.14"}:
            assert numeric_label(label)==p[1]**2-4*p[2]*p[0],task
        else:
            raise AssertionError(("unreviewed remedy",task))


def main():
    data=json.loads(FIXTURE.read_text())
    assert data["fixtureVersion"]==1 and data["source"]["revision"]==PIN
    native=load_pinned(data["source"]["native"])
    banks={r["number"]:{t["id"]:t for t in load_pinned(r)} for r in data["source"]["banks"]}
    counts={}
    for case in data["cases"]:
        deck=case["definition"]
        kind=case["id"]
        digest=hashlib.sha256(json.dumps(deck,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()
        assert digest==REVIEWED[kind],(kind,"reviewed content changed")
        cards={c["id"]:c for c in deck["cards"]}
        rules={r["cardId"]:r for r in deck["rules"]}
        assert len(cards)==len(rules)==len(case["cardSources"])
        for src in case["cardSources"]:
            cid,task,n=src["cardId"],src["taskId"],src["number"]
            original=banks[n][task];native_row=native[str(n)][task];card=cards[cid];r=rules[cid]
            assert original["task"]==n and original["sourceId"]==src["sourceId"]
            assert original["acceptedAnswers"]==src["acceptedAnswers"] and original["answerStatus"]==src["answerStatus"]=="source-answer"
            assert card["label"]==native_row["statement"],(task,"source statement changed")
            accepted={frozenset(s) for s in r["acceptedPlacements"]}
            if kind=="solution-shapes":
                assert n==13 and deck["mode"]=="one-of"
                actual=solution(card["label"])
                for key in original["acceptedAnswers"]:
                    assert interval_choice(native_row["choices"][int(key)-1])==actual,(task,"original answer mismatch",actual)
                assert accepted=={frozenset([shape_bucket(actual)])},task
            elif kind=="power-structures":
                assert n==8 and deck["mode"]=="all"
                categories,value=power_categories(card["label"])
                assert all(Fraction(a.replace(",","."))==value for a in original["acceptedAnswers"]),(task,value)
                assert accepted=={frozenset(categories)},(task,categories)
            elif kind=="equation-methods":
                assert n==9 and deck["mode"]=="one-of"
                methods,value=equation_categories(card["label"])
                assert all(Fraction(a.replace(",","."))==value for a in original["acceptedAnswers"]),(task,value)
                assert accepted=={frozenset([m]) for m in methods},(task,methods)
            else:raise AssertionError(kind)
            correction=r["correction"]
            assert correction["prompt"].strip()!=card["label"].strip()
            assert correction["correctChoiceId"] in {c["id"] for c in correction["choices"]}
            assert len({c["label"] for c in correction["choices"]})==len(correction["choices"])
            verify_correction(task,card["label"],r)
        counts[kind]=len(cards)
    assert counts=={"solution-shapes":10,"power-structures":8,"equation-methods":8},counts
    print("PASS: 26 exact OGE source cards; 10 solution structures, 8 full exponent-property sets, 8 equation methods; all original and corrective answer keys verified with exact arithmetic.")


if __name__=="__main__":
    main()
