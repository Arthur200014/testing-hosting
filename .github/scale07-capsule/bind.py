"""In-process binding only. Not a dispatch workflow, admission gate or file transfer."""
from host import host
from buildah_pack import produce,guard
from verify_archive_v2 import capture_build,load_json
from produce_editor import must
def bind(root,result,catalog):
    pin,verify=capture_build(load_json(catalog))
    must(pin==result['payloadSHA256'] and result['runtimeAdmission']=='BLOCKED' and result['imageBuilt'] is False,
         'wrong producer input')
    guard(root,pin)
    return pin,verify
def candidate(checkout,workspace):
    root,result,catalog=host(checkout,workspace)
    pin,verify=bind(root,result,catalog)
    (workspace/'phase').write_text('buildah-init')
    job,receipt=produce(root,pin)
    (workspace/'phase').write_text('archive-verification')
    out=verify(job,receipt)
    guard(root,pin)
    must(out['runtimeAdmission']=='BLOCKED' and out['appFiles']==763 and out['payloadSHA256']==pin,
         'wrong archive outcome')
    # Never publish/transfer image data; emit only these checked descriptors.
    return out
if __name__=='__main__': raise SystemExit('Library only: no dispatch or invocation')
