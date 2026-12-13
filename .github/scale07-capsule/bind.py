"""In-process binding only. Not a dispatch workflow, admission gate or file transfer."""
from host import host
from buildah_pack import produce,guard
from verify_archive_v2 import capture_build,load_json,Rejected
import tarfile,json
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
    # The private writer already returned with an empty inventory.
    # No provenance claim: final image hashes are emitted only after all checks.
    progress=(workspace/'phase').write_text
    progress('archive-verification')
    try:
        out=verify(job,receipt,progress=progress)
        progress('archive-recheck')
        guard(root,pin)
        must(out['runtimeAdmission']=='BLOCKED' and out['appFiles']==763 and out['payloadSHA256']==pin,
             'wrong archive outcome')
    except Exception as exc:
        # Never pass exception data or names from the tar into a public log.
        if isinstance(exc,Rejected): reason=str(exc)
        elif isinstance(exc,KeyError): reason='missing-field'
        elif isinstance(exc,(TypeError,AttributeError)): reason='type-error'
        elif isinstance(exc,json.JSONDecodeError): reason='invalid-metadata'
        elif isinstance(exc,(tarfile.TarError,ValueError)): reason='format-error'
        elif isinstance(exc,OSError): reason='io-error'
        else: reason='unexpected-error'
        (workspace/'archive-error').write_text(reason if isinstance(reason,str) and len(reason)<=64 else 'unexpected-error')
        raise
    # Never publish/transfer image data; emit only these checked descriptors.
    return out
if __name__=='__main__': raise SystemExit('Library only: no dispatch or invocation')
