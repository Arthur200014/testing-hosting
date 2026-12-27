#!/usr/bin/env python3
"""Private PDF review package: segment source ordinals, retain text+font geometry,
and extract only bounded diagram regions. Never emit import-ready tasks.

The source PDF must have been obtained through its authorized export function.
No network, no OCR or math-equivalence assertion. All records remain REVIEW_REQUIRED.
Ordinal and page positions are locators, not canonical IDs.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import tempfile
from collections import Counter
from pathlib import Path
from typing import Any

MAX_PDF_BYTES = 100 * 1024 * 1024
MAX_PAGES = 4000
MAX_TASKS = 100_000
MAX_PIXELS = 3_000_000


def pos(x: float) -> float:
    return round(float(x), 3)


def rect_tuple(r) -> list[float]:
    return [pos(x) for x in r]


def intersects(a, b) -> bool:
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def bbox_area(r) -> float:
    return max(0, r[2]-r[0]) * max(0, r[3]-r[1])


def norm(s: str) -> str:
    return s.strip()


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def json_bytes(data) -> bytes:
    return json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8") + b"\n"


def marker(line: dict, page_width: float) -> int | None:
    # Site's observed PDF template numbers live in a distinct left gutter,
    # separated from body x≈94. This is a profile, not a universal parser.
    text = norm(line["text"])
    if not re.fullmatch(r"[1-9]\d{0,3}", text):
        return None
    x0, _, x1, _ = line["bbox"]
    if not (page_width * 0.075 <= x0 < page_width * 0.126 and x1 <= page_width * .139):
        return None
    if not line["spans"] or not all("CMUSerif-Roman" in s["font"] and s["size"] >= 9 for s in line["spans"]):
        return None
    return int(text)


def heading(line: dict, page_width: float, key: str) -> bool:
    if line["bbox"][0] >= page_width * .126:
        return False
    return (norm(line["text"]).startswith(key) and
            any(s["font"].startswith("CMUSerif-Bold") for s in line["spans"]))


def page_lines(page):
    # Text and spatial evidence retained, not collapsed to guessed LaTeX.
    # This preserves exact PDF span sequence and bbox so stacked fractions,
    # subscripts, superscripts and special-font glyphs can be reconstructed by reviewer.
    items = []
    for bi, block in enumerate(page.get_text("dict")["blocks"]):
        if block["type"] != 0:
            continue
        for li, line in enumerate(block["lines"]):
            spans = [
                {"text": s["text"], "font": s["font"], "size": pos(s["size"]),
                 "flags": s["flags"], "bbox": rect_tuple(s["bbox"]),
                 "origin": rect_tuple(s["origin"])}
                for s in line["spans"]
            ]
            if not spans:
                continue
            items.append({"id": f"b{bi}.l{li}", "bbox": rect_tuple(line["bbox"]),
                          "text": "".join(s["text"] for s in spans), "spans": spans})
    # Header appears first in source order but PDF glyphs can be out of order
    # inside a visual line. This sort is only for section assignment, not math.
    return sorted(items, key=lambda x: (x["bbox"][1], x["bbox"][0], x["id"]))


def is_math_line(line) -> bool:
    return any(s["font"].startswith(("CMMI","CMR","CMSY","CMEX","MSAM","MSBM")) for s in line["spans"])


def has_suspect_glyph(line) -> bool:
    return any(any((ord(c)<32 and c not in "\r\n\t") or c=="\ufffd" or 0xE000<=ord(c)<=0xF8FF for c in s["text"])
               for s in line["spans"])


def include_label_bounds(candidate, lines, width, height):
    # Only small labels close to drawing (not prose/formula lines). Reviewer
    # must confirm exact crop; this is a candidate, not an accepted figure.
    x0,y0,x1,y1=candidate
    expanded=[max(0,x0-9),max(0,y0-9),min(width,x1+9),min(height,y1+9)]
    changed=True
    while changed:
        changed=False
        for l in lines:
            if len(l["text"]) > 50 or max(s["size"] for s in l["spans"]) > 9:
                continue
            r=l["bbox"]
            if intersects(expanded,[r[0]-2,r[1]-2,r[2]+2,r[3]+2]):
                if not intersects(candidate,[r[0]-14,r[1]-14,r[2]+14,r[3]+14]):
                    continue
                new=[max(0,min(expanded[0],r[0]-3)),max(0,min(expanded[1],r[1]-3)),
                     min(width,max(expanded[2],r[2]+3)),min(height,max(expanded[3],r[3]+3))]
                if new!=expanded:
                    expanded=new; changed=True
    return expanded


def find_figures(page, lines, pn):
    # Vector clusters include boxed task-number markers. Discard left-gutter
    # boxes and tiny rules. Remaining crops are *review candidates*.
    width,height=page.rect.width,page.rect.height
    found=[]
    for idx,rect in enumerate(page.cluster_drawings()):
        if rect.width<25 or rect.height<25 or rect.x0<width*.14:
            continue
        base=rect_tuple(rect)
        r=include_label_bounds(base,lines,width,height)
        # Tighten only *padding* when neighboring prose sits just above/below
        # the drawing. Never cut into the vector-cluster rectangle. Labels still
        # require visual review after the crop.
        for l in lines:
            if max(z["size"] for z in l["spans"])<=9 or len(l["text"].strip())<=12:
                continue
            b=l["bbox"]
            if not intersects(r,b): continue
            if b[3]<=base[1] and b[3]>r[1]:
                r[1]=max(r[1],b[3]+.25)
            elif b[1]>=base[3] and b[1]<r[3]:
                r[3]=min(r[3],b[1]-.25)
        if bbox_area(r)>width*height*.22:
            continue
        # A crop may contain ordinary prose/formula adjacent to the diagram;
        # report and do not render candidate in that case, preserving bbox.
        nearby=[l["id"] for l in lines if intersects(r,l["bbox"]) and
                max(s["size"] for s in l["spans"]) > 9 and len(l["text"].strip())>12]
        found.append({"id":f"p{pn}.v{idx}","page":pn,"bbox":rect_tuple(r),"kind":"vector-diagram-candidate",
                      "status":"REVIEW_REQUIRED", "nearbyLargeText":nearby})
    # Embedded raster images are separate from vector figures. Skip likely
    # page branding (header) without classifying it as a math attachment.
    for idx,info in enumerate(page.get_image_info(xrefs=True)):
        r=rect_tuple(info["bbox"])
        if r[3]<height*.06 and r[0]>width*.65:
            continue
        if bbox_area(r)<=2 or bbox_area(r)>width*height*.65:
            continue
        found.append({"id":f"p{pn}.i{idx}","page":pn,"bbox":r,"kind":"embedded-image-candidate",
                      "status":"REVIEW_REQUIRED", "nearbyLargeText":[]})
    return found


def render_candidate(page, figure, output: Path, fitz):
    if figure["nearbyLargeText"]:
        figure["renderStatus"]="SKIPPED_OVERLAPPING_PROSE"
        return
    r=fitz.Rect(figure["bbox"])
    if r.width<=0 or r.height<=0 or r.get_area()>page.rect.get_area()*.65:
        figure["renderStatus"]="SKIPPED_SIZE"
        return
    scale=min(3.0,math.sqrt(MAX_PIXELS/(r.width*r.height)))
    if scale<1:
        figure["renderStatus"]="SKIPPED_SIZE"
        return
    # A bounded region, NEVER a page raster. White background, no source markup.
    pix=page.get_pixmap(matrix=fitz.Matrix(scale,scale), clip=r, alpha=False,colorspace=fitz.csRGB)
    path=output/"figure-candidates"/(figure["id"]+".png")
    path.parent.mkdir(exist_ok=True,mode=0o700)
    data=pix.tobytes("png")
    path.write_bytes(data);path.chmod(0o600)
    figure["file"]=str(path.relative_to(output));figure["sha256"]=sha(data);figure["bytes"]=len(data)
    figure["renderStatus"]="CANDIDATE_EXTRACTED"


def between(position,start,end):
    return start<=position<end


def inspect(pdf:Path, source_url:str, expected:int, output:Path) -> dict:
    import fitz  # PyMuPDF installed locally, no remote access
    if not pdf.is_file() or not 0<pdf.stat().st_size<=MAX_PDF_BYTES:
        raise ValueError("PDF_SIZE")
    if expected<1 or expected>MAX_TASKS:
        raise ValueError("INVALID_EXPECTED_COUNT")
    from urllib.parse import urlparse
    p=urlparse(source_url)
    if p.scheme!="https" or not p.hostname or p.username or p.password or p.fragment:
        raise ValueError("INVALID_SOURCE_URL")
    if re.search(r"(?i)(token|session|signature|secret|password|access[_-]?key)=",p.query):
        raise ValueError("INVALID_SOURCE_URL")
    pdf_hash=sha(pdf.read_bytes())
    doc=fitz.open(pdf)
    if doc.needs_pass or not 0<len(doc)<=MAX_PAGES:
        raise ValueError("INVALID_PDF")
    pages=[]
    start_markers=[]
    sol_markers=[]
    answer_markers=[]
    for i,page in enumerate(doc):
        pn=i+1
        lines=page_lines(page)
        figures=find_figures(page,lines,pn)
        for f in figures:
            render_candidate(page,f,output,fitz)
        pages.append({"page":pn,"size":rect_tuple((0,0,page.rect.width,page.rect.height)),
                      "lines":lines,"figures":figures})
        for l in lines:
            p=(pn,l["bbox"][1])
            n=marker(l,page.rect.width)
            if n is not None:
                start_markers.append((n,p,l["id"]))
            if heading(l,page.rect.width,"Решение"):
                sol_markers.append((p,l["id"]))
            if heading(l,page.rect.width,"Ответ:"):
                answer_markers.append((p,l["id"]))
    doc.close()
    records=[]
    coverage_error=[]
    sequence=[n for n,_,_ in start_markers]
    if sequence!=list(range(1,expected+1)):
        coverage_error.append("ORDINAL_COUNT_OR_ORDER_MISMATCH")
    end_book=(len(pages)+1,0)
    for i,(ordinal,begin,marker_id) in enumerate(start_markers):
        end=start_markers[i+1][1] if i+1<len(start_markers) else end_book
        ss=[p for p,id in sol_markers if between(p,begin,end)]
        aa=[p for p,id in answer_markers if between(p,begin,end)]
        reasons=["ORIGINAL_TASK_ID_NOT_PRESENT","PDF_MATH_AND_LAYOUT_UNVERIFIED"]
        if len(ss)!=1: reasons.append("SOLUTION_HEADING_COUNT")
        if len(aa)!=1: reasons.append("ANSWER_HEADING_COUNT")
        if len(ss)==len(aa)==1 and ss[0]>=aa[0]: reasons.append("SOLUTION_ANSWER_ORDER")
        def locs(s,e):
            lines=[]; figs=[]
            for pg in pages:
                for l in pg["lines"]:
                    pos=(pg["page"],l["bbox"][1])
                    if between(pos,s,e) and not (pos==begin and l["id"]==marker_id):
                        lines.append({"page":pg["page"],"id":l["id"]})
                for f in pg["figures"]:
                    pos=(pg["page"],f["bbox"][1])
                    if between(pos,s,e):
                        figs.append(f["id"])
            return {"lines":lines,"figures":figs}
        segment_ok=len(ss)==len(aa)==1 and ss[0]<aa[0]
        record={"ordinal":ordinal,"sourceLocator":{"pdfSha256":pdf_hash,"sourceUrl":source_url,"page":begin[0],
                  "y":begin[1],"endPage":min(end[0],len(pages)),"endY":end[1]},
                "status":"REVIEW_REQUIRED","reasons":reasons}
        if segment_ok:
            record["statement"]=locs(begin,ss[0])
            record["solution"]=locs(ss[0],aa[0])
            record["answer"]=locs(aa[0],end)
        else:
            record["unsegmented"]=locs(begin,end)
        records.append(record)
    candidates=[f for p in pages for f in p["figures"]]
    result={"schemaVersion":1,"profile":"profimatika-latex-export-v1","sourceUrl":source_url,
            "pdfSha256":pdf_hash,"expectedTasks":expected,"pages":pages,"records":records,
            "counts":{"expectedTasks":expected,"candidateOrdinals":len(sequence),"solutionHeadings":len(sol_markers),
                      "answerHeadings":len(answer_markers),
                      "segmentCandidates":sum("statement" in r for r in records),
                      "mathLines":sum(is_math_line(l) for p in pages for l in p["lines"]),
                      "suspectGlyphLines":sum(has_suspect_glyph(l) for p in pages for l in p["lines"]),
                      "figureCandidates":len(candidates),"figureCrops":sum("file" in f for f in candidates),
                      "acceptedTasks":0},
            "coverageErrors":coverage_error,"reviewRequired":True}
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf",required=True,type=Path)
    parser.add_argument("--source-url",required=True)
    parser.add_argument("--expected",required=True,type=int)
    parser.add_argument("--output",required=True,type=Path)
    args=parser.parse_args()
    os.umask(0o077)
    if args.output.exists(): raise SystemExit("OUTPUT_EXISTS")
    args.output.parent.mkdir(exist_ok=True,parents=True)
    candidate=Path(tempfile.mkdtemp(prefix=".pdf-review-",dir=args.output.parent))
    try:
        report=inspect(args.pdf,args.source_url,args.expected,candidate)
        path=candidate/"review.json"
        path.write_bytes(json_bytes(report));path.chmod(0o600)
        candidate.rename(args.output)
        print(json.dumps({**report["counts"],"coverageErrors":report["coverageErrors"]},sort_keys=True))
        return 2 if report["coverageErrors"] else 0
    except Exception:
        shutil.rmtree(candidate,ignore_errors=True)
        raise


if __name__=="__main__":
    raise SystemExit(main())
