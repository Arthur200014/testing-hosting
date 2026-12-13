"""Only the locked host's URL allowlist and SHA512 reader, no dispatch."""
import base64, hashlib, json, re, urllib.request
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a): raise ValueError('redirect rejected')
def digest(raw): return hashlib.sha512(raw).hexdigest()
def pins(root):
    lock=(root/'board-prototype/package-lock.json').read_bytes()
    if hashlib.sha256(lock).hexdigest()!='f69c4b5a8934c3dfabd796f0f1df312e299b18eda87ff6daf5dff494624484a4': raise ValueError('wrong source')
    items={}
    for k,m in json.loads(lock)['packages'].items():
        if not k: continue
        url=m['resolved']
        if not re.fullmatch(r'https://registry\.npmjs\.org/(?:@[A-Za-z0-9._-]+/)?[A-Za-z0-9._-]+/-/[A-Za-z0-9._-]+\.tgz',url): raise ValueError('url')
        if not re.fullmatch('sha512-[A-Za-z0-9+/]{86}==',m['integrity']): raise ValueError('sri')
        raw=base64.b64decode(m['integrity'][7:],validate=True)
        if len(raw)!=64 or items.setdefault(url,raw.hex())!=raw.hex(): raise ValueError('duplicated pin')
    if len(items)!=348 or len(set(items.values()))!=348: raise ValueError('unexpected pins')
    return items
