#!/usr/bin/env python3
"""Offline, data-only normalization for licensed practice-bank exports.

No HTTP, browser automation, DB write or rendering/evaluation of source code.
An input record is either structured data or exported semantic HTML accompanied
by explicit source metadata and an asset map. Unsupported data is quarantined.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import stat
import tempfile
import unicodedata
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

SCHEMA_VERSION = 1
MAX_ASSET_BYTES = 5 * 1024 * 1024
MAX_HTML_CHARS = 500_000
MAX_TEXT_CHARS = 200_000
MAX_BLOCKS = 2_000
MAX_LATEX_CHARS = 16_000
MAX_INPUT_BYTES = 256 * 1024 * 1024
MAX_RECORDS = 100_000
MAX_HTML_DEPTH = 256
ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$")
PDF_EVIDENCE_ID = re.compile(r"^pdf:([0-9a-f]{64}):([1-9][0-9]{0,8})$")
# Exact authorized variant solution PDF locator; no alternate hosts, ports, suffixes or URL decorations.
VARIANT_PDF_SOURCE = re.compile(r"https://bank-zadach\.ru/variant/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/pdf/solutions")
DIGEST_RE = re.compile(r"^[0-9a-f]{64}$")
UNKNOWN_BANK = "bank-not-verified"
UNKNOWN_BANK_TITLE = "Банк не установлен (PDF)"
VERIFY_FIELDS = {"statement", "solution", "answer", "math", "figures", "readingOrder"}

ALLOWED_ASSETS = {
    "image/png": ".png", "image/jpeg": ".jpg", "text/plain": ".txt",
}
# Only inert LaTeX rendering. Not an interpreter / math equivalence proof. Browser
# must render KaTeX with trust=false and its own limits (never raw HTML).
DANGEROUS_TEX = re.compile(
    r"\\(?:html\w*|href|url|includegraphics|input|include|write|openout|read|"
    r"def|gdef|edef|xdef|let|newcommand|renewcommand|providecommand|csname|catcode|require|"
    r"directlua|special|write18|command|unicode|pmb)(?![A-Za-z])", re.I
)
DROP = {"script", "style", "noscript", "template", "iframe", "object", "embed", "button", "input", "select", "textarea", "form"}
BLOCK = {"p", "div", "section", "article", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "li", "ul", "ol", "dl", "dt", "dd", "figure", "figcaption", "pre", "hr", "br"}
INLINE = {"span", "b", "strong", "em", "i", "u", "s", "small", "mark", "label", "a", "abbr", "time"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}

class Rejected(ValueError):
    """Reason code only, with no imported contents in diagnostics."""
    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def check(ok: Any, reason: str) -> None:
    if not ok:
        raise Rejected(reason)


def req_str(value: Any, reason: str, limit: int = 1024) -> str:
    check(isinstance(value, str) and 0 < len(value) <= limit and value.strip(), reason)
    check("\x00" not in value and "\ufffd" not in value and
          not any(unicodedata.category(c) in {"Cc", "Cs"} and c not in "\r\n\t" for c in value), reason)
    return value


def req_id(value: Any, reason: str = "INVALID_SOURCE_ID") -> str:
    check(isinstance(value, str) and ID_RE.fullmatch(value) and ".." not in value, reason)
    return value


def req_url(value: Any) -> str:
    value = req_str(value, "INVALID_SOURCE_URL", 2048)
    try:
        p = urlparse(value)
        check(p.scheme == "https" and p.hostname and not p.username and not p.password and not p.fragment, "INVALID_SOURCE_URL")
        check(not re.search(r"(?i)(token|session|signature|secret|password|access[_-]?key)=", p.query), "INVALID_SOURCE_URL")
    except ValueError:
        raise Rejected("INVALID_SOURCE_URL")
    return value


def req_int(value: Any, reason: str, minimum: int, maximum: int) -> int:
    check(type(value) is int and minimum <= value <= maximum, reason)
    return value


def req_dict(value: Any, reason: str) -> dict:
    check(isinstance(value, dict), reason)
    return value


def req_list(value: Any, reason: str, limit: int = MAX_RECORDS) -> list:
    check(isinstance(value, list) and len(value) <= limit, reason)
    return value


def allowed_keys(d: dict, keys: set[str], reason: str) -> None:
    check(set(d) <= keys, reason)


def canonical(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def validate_latex(value: str) -> str:
    value = req_str(value, "INVALID_LATEX", MAX_LATEX_CHARS)
    check(not DANGEROUS_TEX.search(value), "UNSAFE_LATEX")
    check(not any(c in value for c in ("<script", "\x00", "\ufffd")), "INVALID_LATEX")
    # Do not silently repair malformed input. Pair literal braces ignoring escaped braces.
    depth = 0
    escaped = False
    for c in value:
        if escaped:
            escaped = False
        elif c == "\\":
            escaped = True
        elif c == "{":
            depth += 1
            check(depth <= 128, "INVALID_LATEX")
        elif c == "}":
            depth -= 1
            check(depth >= 0, "INVALID_LATEX")
    check(depth == 0 and not escaped, "INVALID_LATEX")
    return value


ATTACHMENT_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}\.txt")
MAX_TEXT_ASSET_BYTES = 1024 * 1024

def attachment_name(name: Any) -> str:
    check(isinstance(name, str) and ATTACHMENT_NAME.fullmatch(name) is not None
          and ".." not in name and name[-5] != " ", "INVALID_ATTACHMENT_NAME")
    return name

def validate_text_asset(data: bytes) -> None:
    check(0 < len(data) <= MAX_TEXT_ASSET_BYTES, "INVALID_ASSET_SIZE")
    try:
        decoded = data.decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        raise Rejected("INVALID_TEXT_ASSET")
    check(all(c in "\t\r\n" or not (ord(c)<32 or 127<=ord(c)<=159) for c in decoded),
          "INVALID_TEXT_ASSET")

def validate_raster(data: bytes, media_type: str) -> None:
    # Pillow is explicit optional dependency for image validation; fail closed if absent.
    try:
        from PIL import Image
        import io
        import warnings
    except ImportError:
        raise Rejected("RASTER_VALIDATOR_UNAVAILABLE")
    expected = {"image/png": "PNG", "image/jpeg": "JPEG"}[media_type]
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as im:
                check(im.format == expected and 0 < im.width <= 10000 and 0 < im.height <= 10000
                      and im.width * im.height <= 40_000_000 and getattr(im, "n_frames", 1) == 1, "INVALID_RASTER")
                im.verify()
    except Rejected:
        raise
    except Exception:
        raise Rejected("INVALID_RASTER")


@dataclass(frozen=True)
class Asset:
    id: str
    sha256: str
    mediaType: str
    file: str
    bytes: int

    def as_dict(self):
        return dict(id=self.id, sha256=self.sha256, mediaType=self.mediaType, file=self.file, bytes=self.bytes)


class AssetStore:
    def __init__(self, root: Path, output: Path, mapping: Any):
        self.root = root.resolve(strict=True)
        self.output = output
        self.mapping = req_dict(mapping, "INVALID_ASSET_MAP")
        self.assets: dict[str, Asset] = {}

    def from_export_ref(self, ref: Any, *, attachment: bool = False) -> str:
        # Never resolve a host/path from foreign HTML. Map each exact ref to a
        # separately obtained authorized local file, supplied by acquisition.
        check(isinstance(ref, str) and ref in self.mapping, "MISSING_ASSET")
        spec = req_dict(self.mapping[ref], "INVALID_ASSET")
        allowed_keys(spec, {"file", "mediaType", "sha256", "bytes"}, "INVALID_ASSET")
        relative = req_str(spec.get("file"), "INVALID_ASSET_PATH", 1024)
        rel = Path(relative)
        check(not rel.is_absolute() and ".." not in rel.parts, "INVALID_ASSET_PATH")
        try:
            path = (self.root / rel).resolve(strict=True)
            check(path.is_relative_to(self.root) and path.is_file(), "INVALID_ASSET_PATH")
            st = path.stat()
            check(stat.S_ISREG(st.st_mode) and 0 < st.st_size <= MAX_ASSET_BYTES, "INVALID_ASSET_SIZE")
            with path.open("rb") as f:
                data = f.read(MAX_ASSET_BYTES + 1)
        except (OSError, RuntimeError):
            raise Rejected("INVALID_ASSET_PATH")
        check(len(data) == st.st_size, "INVALID_ASSET_SIZE")
        digest = sha(data)
        if "sha256" in spec:
            check(spec["sha256"] == digest, "ASSET_HASH_MISMATCH")
        if "bytes" in spec:
            check(type(spec["bytes"]) is int and spec["bytes"] == len(data), "ASSET_SIZE_MISMATCH")
        media = spec.get("mediaType")
        check(media in ALLOWED_ASSETS, "UNSUPPORTED_ASSET_TYPE")
        check(attachment == (media == "text/plain"), "ASSET_TYPE_MISMATCH")
        if attachment:
            check(rel.suffix == ".txt" and "sha256" in spec and "bytes" in spec, "INVALID_TEXT_ASSET")
            validate_text_asset(data)
        else:
            validate_raster(data, media)
        asset_id = digest
        existing = self.assets.get(asset_id)
        if existing:
            check(existing.mediaType == media, "ASSET_TYPE_CONFLICT")
            return asset_id
        filename = f"assets/{digest}{ALLOWED_ASSETS[media]}"
        dest = self.output / filename
        dest.parent.mkdir(exist_ok=True, mode=0o700)
        dest.write_bytes(data)
        dest.chmod(0o600)
        self.assets[asset_id] = Asset(asset_id, digest, media, filename, len(data))
        return asset_id


@dataclass
class Element:
    tag: str
    attrs: dict[str, str] = field(default_factory=dict)
    children: list[Any] = field(default_factory=list)


class SemanticParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Element("root")
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        node = Element(tag.lower(), dict((k.lower(), v or "") for k, v in attrs))
        self.stack[-1].children.append(node)
        if tag.lower() not in VOID:
            check(len(self.stack) <= MAX_HTML_DEPTH, "HTML_NESTING_LIMIT")
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag.lower() not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        # HTML export may contain omitted closing tags; never consume neighboring
        # subtrees if unmatched. Walk only the current open ancestors.
        tag = tag.lower()
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def text_of(el: Element) -> str:
    return "".join(x if isinstance(x, str) else text_of(x) for x in el.children)


def tex_annotations(el: Element) -> list[str]:
    if el.tag == "annotation" and el.attrs.get("encoding", "").lower() in {"application/x-tex", "application/tex", "text/x-tex"}:
        return [text_of(el)]
    return [v for node in el.children if isinstance(node, Element) for v in tex_annotations(node)]


def html_blocks(value: Any, assets: AssetStore) -> list[dict]:
    html = req_str(value, "INVALID_HTML", MAX_HTML_CHARS)
    parser = SemanticParser()
    parser.feed(html)
    parser.close()
    out: list[dict] = []
    text = ""
    def flush():
        nonlocal text
        if text.strip():
            # Keep significant whitespace and explicit boundaries; trim only runaway formatting indentation.
            cleaned = re.sub(r"[\r\n\t ]+", " ", text)
            if cleaned.strip():
                out.append({"type": "text", "text": cleaned})
        text = ""
    def emit_tex(latex, display=False):
        flush()
        out.append({"type": "math", "latex": validate_latex(latex), "display": bool(display)})
    def walk(el: Element | str, display_math=False, pre=False):
        nonlocal text
        if isinstance(el, str):
            text += el
            return
        if el.tag in DROP or el.attrs.get("aria-hidden") == "true" and el.tag != "math":
            return
        cls = set(el.attrs.get("class", "").split())
        if el.tag == "math" or "katex" in cls or "mathjax" in {x.lower() for x in cls} or el.tag == "mjx-container":
            tex = tex_annotations(el)
            if not tex:
                direct = el.attrs.get("data-latex")
                if direct:
                    tex = [direct]
            check(len(set(tex)) == 1 and len(tex) > 0, "MATH_SOURCE_MISSING_OR_AMBIGUOUS")
            emit_tex(tex[0], display_math or el.attrs.get("display") == "block")
            return
        if "katex-display" in cls:
            # Outer wrapper, only one semantic math node expected.
            for child in el.children:
                walk(child, True)
            return
        if "katex-html" in cls or "katex-mathml" in cls:
            # A detached math renderer is ambiguous (parent normally handled above).
            raise Rejected("MATH_SOURCE_MISSING_OR_AMBIGUOUS")
        if el.tag == "img":
            flush()
            block = {"type": "image", "assetId": assets.from_export_ref(el.attrs.get("src"))}
            if el.attrs.get("alt", "").strip():
                block["alt"] = req_str(el.attrs["alt"], "INVALID_ASSET_ALT", 1024)
            out.append(block)
            return
        if el.tag in {"svg", "table", "sup", "sub", "mathml", "canvas", "video", "audio", "code", "pre"}:
            # These require an explicit lossless data adapter; never flatten fractions,
            # table relationships, interactive code or inline diagram to meaningless text.
            raise Rejected("UNSUPPORTED_SEMANTIC_ELEMENT_" + el.tag.upper())
        if el.tag == "root":
            for child in el.children:
                walk(child)
            return
        check(el.tag in BLOCK or el.tag in INLINE, "UNSUPPORTED_HTML_ELEMENT")
        if el.tag in BLOCK:
            flush()
        if el.tag == "li":
            text += "• "
        for child in el.children:
            walk(child, display_math)
        if el.tag in BLOCK:
            flush()
    walk(parser.root)
    flush()
    return out


def normalize_blocks(value: Any, assets: AssetStore) -> list[dict]:
    if isinstance(value, str):
        blocks = html_blocks(value, assets)
    else:
        blocks = req_list(value, "INVALID_BLOCKS", MAX_BLOCKS)
        out = []
        for raw in blocks:
            b = req_dict(raw, "INVALID_BLOCK")
            kind = b.get("type")
            if kind == "text":
                allowed_keys(b, {"type", "text"}, "INVALID_BLOCK")
                out.append({"type": kind, "text": req_str(b.get("text"), "INVALID_TEXT", MAX_TEXT_CHARS)})
            elif kind == "math":
                allowed_keys(b, {"type", "latex", "display"}, "INVALID_BLOCK")
                check(type(b.get("display", False)) is bool, "INVALID_BLOCK")
                out.append({"type": kind, "latex": validate_latex(b.get("latex")), "display": b.get("display", False)})
            elif kind in {"image", "attachment"}:
                allowed_keys(b, {"type", "assetRef", "alt"}, "INVALID_BLOCK")
                ref = assets.from_export_ref(b.get("assetRef"), attachment=kind == "attachment")
                normalized = {"type": kind, "assetId": ref}
                if kind == "attachment":
                    normalized["alt"] = attachment_name(b.get("alt"))
                elif b.get("alt"):
                    normalized["alt"] = req_str(b["alt"], "INVALID_ASSET_ALT", 1024)
                out.append(normalized)
            else:
                raise Rejected("UNSUPPORTED_BLOCK_TYPE")
        blocks = out
    check(0 < len(blocks) <= MAX_BLOCKS and sum(len(x.get("text", "")) for x in blocks) <= MAX_TEXT_CHARS,
          "INVALID_BLOCKS")
    return blocks


def normalize_answer(value: Any) -> dict:
    a = req_dict(value, "ANSWER_MISSING_OR_AMBIGUOUS")
    allowed_keys(a, {"kind", "accepted", "choices"}, "INVALID_ANSWER")
    k = a.get("kind")
    if k == "manual":
        check(not a.get("accepted") and not a.get("choices"), "INVALID_ANSWER")
        return {"kind": "manual"}
    check(k in {"exact", "choice"}, "UNSUPPORTED_ANSWER_KIND")
    texts = req_list(a.get("accepted"), "ANSWER_MISSING_OR_AMBIGUOUS", 100)
    check(len(texts) > 0, "ANSWER_MISSING_OR_AMBIGUOUS")
    accepted = sorted(set(req_str(v, "INVALID_ANSWER", 1000) for v in texts))
    out = {"kind": k, "accepted": accepted}
    if k == "choice":
        choices = req_list(a.get("choices"), "CHOICES_MISSING", 50)
        check(len(choices) >= 2, "CHOICES_MISSING")
        choices = [req_str(v, "INVALID_ANSWER", 1000) for v in choices]
        check(len(choices) == len(set(choices)) and set(accepted) <= set(choices), "INVALID_ANSWER")
        out["choices"] = choices
    else:
        check("choices" not in a, "INVALID_ANSWER")
    return out


def normalize_memberships(value: Any) -> list[dict]:
    records = req_list(value, "MEMBERSHIP_MISSING", 1000)
    check(records, "MEMBERSHIP_MISSING")
    out = []
    for m in records:
        m = req_dict(m, "INVALID_MEMBERSHIP")
        allowed_keys(m, {"bankId", "title", "sourceRef", "year"}, "INVALID_MEMBERSHIP")
        o = {"bankId": req_id(m.get("bankId"), "INVALID_BANK_ID")}
        if m.get("title") is not None:
            o["title"] = req_str(m.get("title"), "INVALID_BANK_TITLE", 256)
        if m.get("sourceRef") is not None:
            o["sourceRef"] = req_str(m.get("sourceRef"), "INVALID_SOURCE_REF", 2048)
        if m.get("year") is not None:
            o["year"] = req_int(m.get("year"), "INVALID_YEAR", 1900, 2200)
        if o["bankId"] == UNKNOWN_BANK:
            check(o.get("title") == UNKNOWN_BANK_TITLE and "year" not in o and o.get("sourceRef"), "INVALID_UNKNOWN_BANK")
        out.append(o)
    return sorted({canonical(o): o for o in out}.values(), key=canonical)


def normalize_task(r: Any, assets: AssetStore, provider: str) -> dict:
    r = req_dict(r, "INVALID_TASK")
    allowed_keys(r, {"sourceId", "sourceUrl", "exam", "subject", "number", "topic", "subtopic",
                     "familyId", "difficulty", "memberships", "statement", "answer", "solutions",
                     "classifications", "stimulusId", "position",
                     "reviewStatus", "originEvidence", "reviewEvidence"}, "UNKNOWN_TASK_FIELD")
    # Explicit reviewed status for source types which may have lost math, or
    # structured export where semantic blocks preserve exact source.
    check(r.get("reviewStatus") in {"semantic-export", "human-reviewed", "machine-verified"}, "REVIEW_REQUIRED")
    source_id = req_id(r.get("sourceId"))
    source_url = req_url(r.get("sourceUrl"))
    # An occurrence in a complete original solution variant may lack a
    # source subtopic. Permit literal empty only for exact variant provenance;
    # all machine evidence gates are still checked below before acceptance.
    allow_unknown_subtopic = (PDF_EVIDENCE_ID.fullmatch(source_id) is not None
                              and VARIANT_PDF_SOURCE.fullmatch(source_url) is not None
                              and r.get("reviewStatus") == "machine-verified")
    def subtopic(value):
        return "" if allow_unknown_subtopic and value == "" else req_str(value, "INVALID_SUBTOPIC", 256)
    o = {
        "sourceId": source_id,
        "sourceUrl": source_url,
        "exam": req_str(r.get("exam"), "INVALID_EXAM", 128),
        "subject": req_str(r.get("subject"), "INVALID_SUBJECT", 128),
        "number": req_int(r.get("number"), "INVALID_NUMBER", 1, 1000),
        "topic": req_str(r.get("topic"), "INVALID_TOPIC", 256),
        "subtopic": subtopic(r.get("subtopic")),
        "memberships": normalize_memberships(r.get("memberships")),
        "statement": normalize_blocks(r.get("statement"), assets),
        "answer": normalize_answer(r.get("answer")),
    }
    if r.get("familyId") is not None:
        o["familyId"] = req_id(r["familyId"], "INVALID_FAMILY_ID")
    if r.get("difficulty") is not None:
        o["difficulty"] = req_str(r["difficulty"], "INVALID_DIFFICULTY", 64)
    if r.get("classifications") is not None:
        cls = req_list(r["classifications"], "INVALID_CLASSIFICATIONS", 100)
        fields = {"exam","subject","number","topic","subtopic"}
        cs = []
        for c in cls:
            c = req_dict(c,"INVALID_CLASSIFICATION")
            check(set(c)==fields,"INVALID_CLASSIFICATION")
            cs.append({"exam":req_str(c["exam"],"INVALID_EXAM",128),
                       "subject":req_str(c["subject"],"INVALID_SUBJECT",128),
                       "number":req_int(c["number"],"INVALID_NUMBER",1,1000),
                       "topic":req_str(c["topic"],"INVALID_TOPIC",256),
                       "subtopic":subtopic(c["subtopic"])})
        o["classifications"] = sorted({canonical(c):c for c in cs}.values(),key=canonical)
    if r.get("stimulusId") is not None or r.get("position") is not None:
        o["stimulusId"] = req_id(r.get("stimulusId"),"INVALID_STIMULUS_ID")
        o["position"] = req_int(r.get("position"),"INVALID_STIMULUS_POSITION",1,1000)
    solutions = req_list(r.get("solutions"), "SOLUTION_MISSING_OR_AMBIGUOUS", 50)
    check(solutions, "SOLUTION_MISSING_OR_AMBIGUOUS")
    o["solutions"] = []
    for s in solutions:
        s = req_dict(s, "INVALID_SOLUTION")
        allowed_keys(s, {"title", "blocks"}, "INVALID_SOLUTION")
        v = {"blocks": normalize_blocks(s.get("blocks"), assets)}
        if s.get("title"):
            v["title"] = req_str(s["title"], "INVALID_SOLUTION_TITLE", 256)
        o["solutions"].append(v)
    # PDF IDs are internal occurrence locators, not source-site task IDs.
    match = PDF_EVIDENCE_ID.fullmatch(o["sourceId"])
    check(not o["sourceId"].startswith("pdf:") or match, "INVALID_PDF_EVIDENCE_ID")
    unknown = [m for m in o["memberships"] if m["bankId"] == UNKNOWN_BANK]
    check(not unknown or (len(unknown) == 1 and len(o["memberships"]) == 1 and unknown[0]["sourceRef"] == o["sourceUrl"]), "INVALID_UNKNOWN_BANK")
    variant_pdf = VARIANT_PDF_SOURCE.fullmatch(o["sourceUrl"]) is not None
    static_pdf = o["sourceUrl"] == "https://bank-zadach.ru/variants"
    if static_pdf:
        check(match and provider == "bank-zadach-pdf" and r.get("reviewStatus") == "machine-verified", "STATIC_PDF_MACHINE_EVIDENCE_REQUIRED")
    if variant_pdf:
        check(match and r.get("reviewStatus") == "machine-verified", "PDF_VARIANT_MACHINE_EVIDENCE_REQUIRED")
    if match:
        p = urlparse(o["sourceUrl"])
        catalog_pdf = p.path.startswith("/tasks/") and not p.query and r.get("reviewStatus") in {"human-reviewed", "machine-verified"}
        check(catalog_pdf or variant_pdf or static_pdf, "PDF_SOURCE_CATALOG_REQUIRED")
    if r.get("reviewStatus") == "machine-verified":
        evidence = req_dict(r.get("reviewEvidence"), "MACHINE_EVIDENCE_REQUIRED")
        required = {"pdfSha256", "ordinal", "extractor", "verifier", "recordSha256", "verificationReportSha256", "checks"}
        if static_pdf:
            required |= {"staticCollectionId", "staticSourceKey"}
            collection = evidence.get("staticCollectionId")
            key = evidence.get("staticSourceKey")
            check(isinstance(key, str) and (
                (collection == "bank-zadach-static-100-parameters" and re.fullmatch(r"param(?:00[1-9]|01[0-9]|020)", key)) or
                (collection == "bank-zadach-static-trigonometry-intensive" and re.fullmatch(r"trig00[1-6]", key))
            ), "STATIC_PDF_MACHINE_EVIDENCE_REQUIRED")
        check(set(evidence) == required, "MACHINE_EVIDENCE_REQUIRED")
        check(all(isinstance(evidence.get(k), str) and DIGEST_RE.fullmatch(evidence[k]) for k in ("pdfSha256", "recordSha256", "verificationReportSha256")), "MACHINE_EVIDENCE_REQUIRED")
        ordinal = req_int(evidence["ordinal"], "MACHINE_EVIDENCE_REQUIRED", 1, 999999999)
        extractor = req_str(evidence["extractor"], "MACHINE_EVIDENCE_REQUIRED", 100)
        verifier = req_str(evidence["verifier"], "MACHINE_EVIDENCE_REQUIRED", 100)
        check(extractor != verifier and len({evidence[k] for k in ("pdfSha256", "recordSha256", "verificationReportSha256")}) == 3, "MACHINE_EVIDENCE_REQUIRED")
        checks = req_dict(evidence["checks"], "MACHINE_EVIDENCE_REQUIRED")
        check(set(checks) == VERIFY_FIELDS and all(v is True for v in checks.values()), "MACHINE_EVIDENCE_REQUIRED")
        check(not match or (evidence["pdfSha256"] == match.group(1) and ordinal == int(match.group(2))), "PDF_EVIDENCE_MISMATCH")
        check(evidence["recordSha256"] == sha(canonical({k: v for k, v in r.items() if k not in {"reviewStatus", "reviewEvidence"}})), "MACHINE_EVIDENCE_RECORD_MISMATCH")
        o["pdfEvidence"] = {**evidence, "reviewStatus": "machine-verified"}
    elif r.get("reviewEvidence") is not None:
        raise Rejected("UNEXPECTED_MACHINE_EVIDENCE")
    elif match:
        o["pdfEvidence"] = {"pdfSha256": match.group(1), "ordinal": int(match.group(2)), "reviewStatus": "human-reviewed"}
    # Evidence is not executable or a source fetch; preserve only bounded locator.
    if r.get("originEvidence"):
        req_str(r["originEvidence"], "INVALID_ORIGIN_EVIDENCE", 2048)
    return o


def references(value, valid_ids, reason):
    ids = req_list(value, reason, 2000)
    check(ids and len(ids) == len(set(req_id(i, reason) for i in ids)), reason)
    check(set(ids) <= valid_ids, reason)
    return ids


def normalize_variant(r: Any, valid_ids: set[str], provider: str, local_tasks: dict[str, dict]) -> dict:
    r = req_dict(r, "INVALID_VARIANT")
    allowed_keys(r, {"sourceId", "sourceUrl", "title", "exam", "subject", "taskSourceIds", "taskRefs", "bankId", "year", "difficulty", "minutes", "collectionId", "collectionTitle", "skillRef"}, "INVALID_VARIANT")
    o = {"sourceId": req_id(r.get("sourceId")),
         "title": req_str(r.get("title"), "INVALID_TITLE", 256),
         "exam": req_str(r.get("exam"), "INVALID_EXAM", 128), "subject": req_str(r.get("subject"), "INVALID_SUBJECT", 128)}
    explicit = "taskRefs" in r
    check(explicit != ("taskSourceIds" in r), "INVALID_VARIANT_REFS")
    if explicit:
        refs = req_list(r["taskRefs"], "INVALID_VARIANT_REFS", 500)
        check(bool(refs), "INVALID_VARIANT_REFS")
        normalized = []
        seen = set()
        for ref in refs:
            ref = req_dict(ref, "INVALID_VARIANT_REFS")
            allowed_keys(ref, {"provider", "sourceId"}, "INVALID_VARIANT_REFS")
            p = req_id(ref.get("provider"), "INVALID_VARIANT_REFS")
            sid = req_id(ref.get("sourceId"), "INVALID_VARIANT_REFS")
            check(len(p) <= 100 and (p, sid) not in seen, "INVALID_VARIANT_REFS")
            seen.add((p, sid))
            # Earlier snapshots are resolved only by the importer under its workspace lock.
            # If present in this export, reject a known local track mismatch already here.
            if p == provider and sid in local_tasks:
                task = local_tasks[sid]
                check((task["exam"], task["subject"]) == (o["exam"], o["subject"]), "VARIANT_TRACK_MISMATCH")
            normalized.append({"provider": p, "sourceId": sid})
        o["taskRefs"] = normalized
        if r.get("sourceUrl") is not None:
            o["sourceUrl"] = req_url(r["sourceUrl"])
    else:
        o["sourceUrl"] = req_url(r.get("sourceUrl"))
        ids = references(r.get("taskSourceIds"), valid_ids, "VARIANT_MISSING_TASKS")
        check(len(ids) <= 500, "INVALID_VARIANT_REFS")
        check(all((local_tasks[sid]["exam"], local_tasks[sid]["subject"]) == (o["exam"], o["subject"]) for sid in ids), "VARIANT_TRACK_MISMATCH")
        o["taskSourceIds"] = ids
    if r.get("bankId"):
        o["bankId"] = req_id(r["bankId"], "INVALID_BANK_ID")
    if r.get("year") is not None:
        o["year"] = req_int(r["year"], "INVALID_YEAR", 1900, 2200)
    if r.get("difficulty") is not None:
        o["difficulty"] = req_str(r["difficulty"], "INVALID_DIFFICULTY", 64)
    if r.get("minutes") is not None:
        o["minutes"] = req_int(r["minutes"], "INVALID_MINUTES", 1, 1440)
    if r.get("collectionId") is not None:
        o["collectionId"] = req_id(r["collectionId"], "INVALID_COLLECTION_ID")
    if r.get("collectionTitle") is not None:
        o["collectionTitle"] = req_str(r["collectionTitle"], "INVALID_COLLECTION_TITLE", 256)
    prefix = "tas-skill-practice:"
    reserved = o["sourceId"].startswith(prefix) or o.get("collectionId", "").startswith(prefix)
    if reserved:
        sr = req_dict(r.get("skillRef"), "INVALID_SKILL_PRACTICE")
        allowed_keys(sr, {"provider", "sourceId"}, "INVALID_SKILL_PRACTICE")
        sp = req_id(sr.get("provider"), "INVALID_SKILL_PRACTICE")
        si = req_id(sr.get("sourceId"), "INVALID_SKILL_PRACTICE")
        sid = prefix + hashlib.sha256((sp + "\n" + si).encode("utf-8")).hexdigest()
        check(provider == "tas-original" and len(sp) <= 100 and o["sourceId"] == sid
              and o.get("collectionId") == sid and o.get("collectionTitle") == "Практика TAS по навыку"
              and explicit and 1 <= len(o["taskRefs"]) <= 10
              and all(r.get(k) is None for k in ("sourceUrl", "bankId", "year", "difficulty", "minutes")),
              "INVALID_SKILL_PRACTICE")
        o["skillRef"] = {"provider": sp, "sourceId": si}
    else:
        check("skillRef" not in r, "INVALID_SKILL_PRACTICE")
    return o


def normalize_skill(r: Any, valid_ids: set[str], assets: AssetStore) -> dict:
    r = req_dict(r, "INVALID_SKILL")
    allowed_keys(r, {"sourceId", "sourceUrl", "title", "category", "exam", "subject", "theory", "taskSourceIds", "trainerRef"}, "INVALID_SKILL")
    o = {"sourceId": req_id(r.get("sourceId")), "sourceUrl": req_url(r.get("sourceUrl")),
         "title": req_str(r.get("title"), "INVALID_TITLE", 256),
         "category": req_str(r.get("category"), "INVALID_CATEGORY", 128),
         "exam": req_str(r.get("exam"), "INVALID_EXAM", 128), "subject": req_str(r.get("subject"), "INVALID_SUBJECT", 128),
         "theory": normalize_blocks(r.get("theory"), assets),
         "taskSourceIds": [] if r.get("taskSourceIds") == [] else references(r.get("taskSourceIds"), valid_ids, "SKILL_MISSING_TASKS")}
    if r.get("trainerRef"):
        o["trainerRef"] = req_str(r["trainerRef"], "INVALID_TRAINER_REF", 1024)
    return o


def record_safe_id(r: Any, index: int) -> str:
    value = r.get("sourceId") if isinstance(r, dict) else None
    return value if isinstance(value, str) and ID_RE.fullmatch(value) and ".." not in value else f"unidentified:{index}"


def convert(raw: dict, asset_dir: Path, output: Path) -> dict:
    raw = req_dict(raw, "INVALID_EXPORT")
    allowed_keys(raw, {"schemaVersion", "source", "tasks", "variants", "skills", "assetMap"}, "UNKNOWN_EXPORT_FIELD")
    check(type(raw.get("schemaVersion")) is int and raw["schemaVersion"] == SCHEMA_VERSION, "UNSUPPORTED_SCHEMA")
    src = req_dict(raw.get("source"), "INVALID_SOURCE")
    allowed_keys(src, {"provider", "snapshotId"}, "INVALID_SOURCE")
    src = {"provider": req_id(src.get("provider"), "INVALID_PROVIDER"), "snapshotId": req_id(src.get("snapshotId"), "INVALID_SNAPSHOT")}
    store = AssetStore(asset_dir, output, raw.get("assetMap", {}))
    quarantine = []
    groups = {}
    seen_memberships = 0
    for i, record in enumerate(req_list(raw.get("tasks", []), "INVALID_TASKS")):
        sid = record_safe_id(record, i)
        try:
            t = normalize_task(record, store, src["provider"])
            seen_memberships += len(t["memberships"])
            groups.setdefault(t["sourceId"], []).append((i,t))
        except Rejected as ex:
            quarantine.append({"kind":"task", "sourceId":sid, "index":i, "reason":ex.reason})
    # Any conflicting normalized duplicate OR malformed same-ID occurrence invalidates
    # the whole ID, not only the last record. Keep ordered, exact source IDs.
    rejected_ids = {q["sourceId"] for q in quarantine}
    valid_tasks = []
    for tid, entries in groups.items():
        def core(t):
            return {k:v for k,v in t.items() if k not in {"memberships", "sourceUrl", "originEvidence", "reviewStatus", "classifications", "topic", "subtopic"}}
        keys = {canonical(core(t)) for _,t in entries}
        if tid in rejected_ids or len(keys) != 1:
            for i,_ in entries:
                quarantine.append({"kind":"task","sourceId":tid,"index":i,"reason":"SOURCE_ID_CONFLICT"})
            continue
        _, first = entries[0]
        if len(entries) > 1:
            first = dict(first)
            # Multiple exact observations can contribute membership but preserve
            # primary observation and record source URLs per source bank if present.
            first["memberships"] = sorted({canonical(m):m for _,t in entries for m in t["memberships"]}.values(), key=canonical)
            aliases=[c for _,t in entries for c in t.get("classifications",[])]
            primary_fields=("exam", "subject", "number", "topic", "subtopic")
            primaries=[{k:t[k] for k in primary_fields} for _,t in entries]
            if len({canonical(c) for c in primaries}) > 1:
                aliases.extend(primaries)
            if aliases:
                first["classifications"]=sorted({canonical(c):c for c in aliases}.values(),key=canonical)
            if any(t["sourceUrl"] != first["sourceUrl"] for _, t in entries):
                # If different URL aliases, retain all per-record provenance as separate
                # membership sourceRef values, rather than losing the original URL.
                tagged = []
                for _, t in entries:
                    for m in t["memberships"]:
                        if m.get("sourceRef") is None:
                            m = dict(m, sourceRef=t["sourceUrl"])
                        tagged.append(m)
                first["memberships"] = sorted({canonical(m):m for m in tagged}.values(), key=canonical)
        valid_tasks.append(first)
    # Shared-story question positions must be unique in the same stimulus.
    group_positions={}
    conflicts=set()
    for t in valid_tasks:
        if "stimulusId" in t:
            key=(t["exam"],t["subject"],t["stimulusId"],t["position"])
            prior=group_positions.setdefault(key,t["sourceId"])
            if prior!=t["sourceId"]:
                conflicts.update((prior,t["sourceId"]))
    if conflicts:
        for tid in sorted(conflicts):
            quarantine.append({"kind":"task","sourceId":tid,"reason":"STIMULUS_POSITION_CONFLICT"})
        valid_tasks=[t for t in valid_tasks if t["sourceId"] not in conflicts]
    valid_tasks.sort(key=lambda t: (t["exam"],t["subject"],t["number"],t["sourceId"]))
    valid_ids = {t["sourceId"] for t in valid_tasks}
    def convert_refs(key, converter):
        grouped = {}
        for i, r in enumerate(req_list(raw.get(key, []), f"INVALID_{key.upper()}")):
            sid = record_safe_id(r, i)
            try:
                x = converter(r)
                grouped.setdefault(x["sourceId"], []).append((i,x))
            except Rejected as ex:
                quarantine.append({"kind":key[:-1], "sourceId":sid, "index":i, "reason":ex.reason})
        rejected = {q["sourceId"] for q in quarantine if q["kind"] == key[:-1]}
        out = []
        for sid, xs in grouped.items():
            if sid in rejected or len({canonical(x) for _,x in xs}) != 1:
                for i,_ in xs:
                    quarantine.append({"kind":key[:-1],"sourceId":sid,"index":i,"reason":"SOURCE_ID_CONFLICT"})
            else:
                out.append(xs[0][1])
        return sorted(out, key=lambda x:x["sourceId"])
    local_tasks = {t["sourceId"]: t for t in valid_tasks}
    variants = convert_refs("variants", lambda r:normalize_variant(r,valid_ids,src["provider"],local_tasks))
    skills = convert_refs("skills", lambda r:normalize_skill(r,valid_ids,store))
    used = set()
    for task in valid_tasks:
        for b in task["statement"] + [b for s in task["solutions"] for b in s["blocks"]]:
            if b["type"] in {"image", "attachment"}: used.add(b["assetId"])
    for skill in skills:
        for b in skill["theory"]:
            if b["type"] in {"image", "attachment"}: used.add(b["assetId"])
    for aid, asset in store.assets.items():
        if aid not in used: (output/asset.file).unlink()
    counters = {"inputTasks":len(raw.get("tasks", [])), "acceptedTasks":len(valid_tasks),
                "acceptedMemberships":sum(len(t["memberships"]) for t in valid_tasks),
                "observedMemberships":seen_memberships, "acceptedVariants":len(variants),
                "acceptedSkills":len(skills), "quarantinedRecords":len(quarantine),
                "assets":len(used), "assetBytes":sum(store.assets[a].bytes for a in used)}
    return {"schemaVersion":SCHEMA_VERSION, "source":src, "tasks":valid_tasks, "variants":variants, "skills":skills,
            "assets":[store.assets[a].as_dict() for a in sorted(used)], "quarantine":quarantine, "counts":counters}


def unique_json_pairs(pairs):
    out = {}
    for k,v in pairs:
        if k in out:
            raise Rejected("DUPLICATE_JSON_KEY")
        out[k] = v
    return out


def reject_constant(_):
    raise Rejected("NONFINITE_JSON")


def read_export(p: Path):
    check(p.is_file() and p.stat().st_size <= MAX_INPUT_BYTES, "INVALID_EXPORT_SIZE")
    return json.loads(p.read_bytes(), object_pairs_hook=unique_json_pairs, parse_constant=reject_constant)


def write_package(source: Path, assets: Path, out: Path) -> dict:
    check(not out.exists(), "OUTPUT_EXISTS")
    out.parent.mkdir(parents=True, exist_ok=True)
    candidate = Path(tempfile.mkdtemp(prefix=".bank-convert-", dir=out.parent))
    try:
        manifest = convert(read_export(source), assets, candidate)
        p = candidate / "manifest.json"
        p.write_bytes(canonical(manifest) + b"\n")
        p.chmod(0o600)
        # Recheck exact generated assets against final manifest before atomic exposure.
        for a in manifest["assets"]:
            b = (candidate / a["file"]).read_bytes()
            check(len(b) == a["bytes"] and sha(b) == a["sha256"], "OUTPUT_ASSET_CORRUPT")
        check(not out.exists(), "OUTPUT_EXISTS")
        candidate.rename(out)
        return manifest["counts"]
    except Exception:
        shutil.rmtree(candidate, ignore_errors=True)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--asset-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--allow-quarantine", action="store_true", help="Exit zero even when some records quarantined. Manifest still reports them.")
    args = parser.parse_args()
    os.umask(0o077)
    try:
        counts = write_package(args.input, args.asset_dir, args.output)
        print(json.dumps(counts, sort_keys=True))
        return 2 if counts["quarantinedRecords"] and not args.allow_quarantine else 0
    except Rejected as ex:
        print(json.dumps({"error": ex.reason}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
