"""Synthetic fixture-only unit tests. No provider content/credentials/network."""
from __future__ import annotations
import copy
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest

import convert
import inspect_pdf


def fixture_task(sid="example:alpha"):
    return {
        "sourceId": sid, "sourceUrl": "https://example.invalid/tasks/alpha",
        "exam": "ЕГЭ", "subject": "Математика", "number": 6,
        "topic": "Уравнения", "subtopic": "Синтетический пример", "difficulty": "1",
        "familyId": "example-family", "memberships": [{"bankId":"synthetic","title":"Тестовый банк","year":2027}],
        "statement":[{"type":"text","text":"Решите уравнение "},
                     {"type":"math","latex":"x+11=17","display":False}],
        "answer":{"kind":"exact","accepted":["6"]},
        "solutions":[{"title":"Основное решение","blocks":[{"type":"math","latex":"x=17-11=6","display":True}]}],
        "reviewStatus":"human-reviewed",
    }


def fixture(tasks=None):
    return {"schemaVersion":1,"source":{"provider":"synthetic-provider","snapshotId":"synthetic-1"},
            "tasks":tasks if tasks is not None else [fixture_task()],
            "variants":[],"skills":[],"assetMap":{}}


class ConverterTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.base=Path(self.temp.name)
        self.assets=self.base/"input-assets"
        self.assets.mkdir()
        self.output=self.base/"normalized"
        self.output.mkdir()
    def tearDown(self):
        self.temp.cleanup()
    def cf(self, data):
        return convert.convert(data,self.assets,self.output)
    def write_png(self):
        try:
            from PIL import Image
        except ImportError:
            self.skipTest("Pillow required for raster fixture")
        path=self.assets/"synthetic.png"
        img=Image.new("RGB",(25,20),(255,255,255)); img.putpixel((3,4),(40,90,120)); img.save(path)
        data=path.read_bytes()
        return {"file":"synthetic.png","mediaType":"image/png","sha256":hashlib.sha256(data).hexdigest(),"bytes":len(data)}
    def test_insert_only_manifest_never_silently_admits_mixed_or_quarantined_input(self):
        ordinary=fixture();self.assertNotIn("insertOnly",self.cf(ordinary))
        exact=fixture();exact["insertOnly"]=True;self.assertIs(self.cf(exact)["insertOnly"],True)
        for field in ("variants","skills"):
            mixed=copy.deepcopy(exact);mixed[field]=[{}]
            with self.assertRaises(convert.Rejected): self.cf(mixed)
        bad=copy.deepcopy(exact);bad["tasks"]=[]
        with self.assertRaises(convert.Rejected): self.cf(bad)
        bad=copy.deepcopy(exact);bad["tasks"][0]["solutions"]=[]
        with self.assertRaises(convert.Rejected): self.cf(bad)
        bad=copy.deepcopy(exact);bad["insertOnly"]="true"
        with self.assertRaises(convert.Rejected): self.cf(bad)

    def test_text_attachment_validates_bytes_name_mime_and_order(self):
        task=fixture_task(); task['answer']['accepted']=['2 42']
        data=b"42\r\n-17\t43\n"; (self.assets/'17.txt').write_bytes(data)
        source=fixture([task]); source['assetMap']={'text':{'file':'17.txt','mediaType':'text/plain','sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data)}}
        task['statement'].append({'type':'attachment','assetRef':'text','alt':'17.txt'})
        out=self.cf(source); self.assertEqual(out['counts']['acceptedTasks'],1)
        self.assertEqual(out['tasks'][0]['statement'][-1],{'type':'attachment','assetId':hashlib.sha256(data).hexdigest(),'alt':'17.txt'})
        self.assertEqual(out['tasks'][0]['answer']['accepted'],['2 42'])
        self.assertEqual((self.output/out['assets'][0]['file']).read_bytes(),data)
        for name in ('../17.txt','bad..txt','bad .txt','bad.txt ','data.html','é.txt',''):
            broken=copy.deepcopy(source);broken['tasks'][0]['statement'][-1]['alt']=name
            self.assertEqual(self.cf(broken)['counts']['acceptedTasks'],0,name)
        broken=copy.deepcopy(source);broken['tasks'][0]['statement'][-1]['type']='image'
        self.assertEqual(self.cf(broken)['counts']['acceptedTasks'],0)
        for raw in (b'\x00',b'\xc2\x85',b'\xff',b'\xc0\x80',b'x'*(1024*1024+1)):
            broken=copy.deepcopy(source);(self.assets/'17.txt').write_bytes(raw)
            broken['assetMap']['text'].update(sha256=hashlib.sha256(raw).hexdigest(),bytes=len(raw))
            self.assertEqual(self.cf(broken)['counts']['acceptedTasks'],0)
        (self.assets/'17.txt').write_bytes(data)
        broken=copy.deepcopy(source);del broken['assetMap']['text']['sha256']
        self.assertEqual(self.cf(broken)['counts']['acceptedTasks'],0)
    def pdf_fixture(self):
        t=fixture_task('pdf:'+'a'*64+':1')
        t['sourceUrl']='https://example.invalid/tasks/catalog'
        t['memberships']=[{'bankId':'bank-not-verified','title':'Банк не установлен (PDF)','sourceRef':t['sourceUrl']}]
        t.pop('familyId',None); t.pop('difficulty',None)
        t['reviewStatus']='machine-verified'
        t['reviewEvidence']={'pdfSha256':'a'*64,'ordinal':1,'extractor':'extractor-a','verifier':'verifier-b','recordSha256':convert.sha(convert.canonical({k:v for k,v in t.items() if k not in {'reviewStatus','reviewEvidence'}})),'verificationReportSha256':'b'*64,'checks':{k:True for k in convert.VERIFY_FIELDS}}
        return t
    def test_pdf_machine_provenance(self):
        out=self.cf(fixture([self.pdf_fixture()]));self.assertEqual(out['counts']['acceptedTasks'],1)
        self.assertEqual(out['tasks'][0]['pdfEvidence']['reviewStatus'],'machine-verified')
        self.assertEqual(out['tasks'][0]['memberships'][0]['bankId'],'bank-not-verified')
    def test_variant_pdf_requires_exact_machine_verified_locator(self):
        valid="https://bank-zadach.ru/variant/11111111-2222-4333-8444-555555555555/pdf/solutions"
        def task(url, status="machine-verified", source_id=None):
            t=self.pdf_fixture()
            t["sourceUrl"]=url
            t["memberships"][0]["sourceRef"]=url
            t["reviewStatus"]=status
            if source_id is not None:t["sourceId"]=source_id
            if status=="machine-verified":
                t["reviewEvidence"]["recordSha256"]=convert.sha(convert.canonical({k:v for k,v in t.items() if k not in {"reviewStatus","reviewEvidence"}}))
            else:t.pop("reviewEvidence")
            return t
        self.assertEqual(self.cf(fixture([task(valid)]))["counts"]["acceptedTasks"],1)
        for bad in (valid.replace("bank-zadach.ru","example.invalid"),
                    valid.replace("/pdf/solutions","/pdf"), valid+"?x=1", valid+"?",
                    valid+"#frag",valid.replace("https://","https://user@"),
                    valid.replace("bank-zadach.ru","bank-zadach.ru:443"),
                    valid.replace("/variant/","/%76ariant/"),valid+"/",
                    valid.replace("11111111-2222-4333-8444-555555555555","not-a-uuid")):
            with self.subTest(url=bad):
                self.assertEqual(self.cf(fixture([task(bad)]))["counts"]["acceptedTasks"],0)
        self.assertEqual(self.cf(fixture([task(valid,"human-reviewed")]))["counts"]["acceptedTasks"],0)
        self.assertEqual(self.cf(fixture([task(valid,source_id="synthetic")]))["counts"]["acceptedTasks"],0)
        t=task(valid);t["reviewEvidence"]["checks"]["figures"]=False
        self.assertEqual(self.cf(fixture([t]))["counts"]["acceptedTasks"],0)
        t=task(valid);t["reviewEvidence"]["ordinal"]=2
        self.assertEqual(self.cf(fixture([t]))["counts"]["acceptedTasks"],0)

    def test_only_exact_machine_verified_variant_may_have_literal_empty_subtopic(self):
        valid="https://bank-zadach.ru/variant/11111111-2222-4333-8444-555555555555/pdf/solutions"
        def task(url, subtopic="", classification=False):
            t=self.pdf_fixture()
            t["sourceUrl"]=url
            t["memberships"][0]["sourceRef"]=url
            if classification:
                t["classifications"]=[{k:t[k] for k in ("exam","subject","number","topic","subtopic")}]
                t["classifications"][0]["subtopic"]=subtopic
            else:
                t["subtopic"]=subtopic
            t["reviewEvidence"]["recordSha256"]=convert.sha(convert.canonical({k:v for k,v in t.items() if k not in {"reviewStatus","reviewEvidence"}}))
            return t
        for classification in (False,True):
            with self.subTest(classification=classification):
                out=self.cf(fixture([task(valid,classification=classification)]))
                self.assertEqual(out["counts"]["acceptedTasks"],1)
                result=out["tasks"][0]
                self.assertEqual(result["classifications"][0]["subtopic"] if classification else result["subtopic"],"")
                self.assertEqual(self.cf(fixture([task("https://bank-zadach.ru/tasks/example",classification=classification)]))["counts"]["acceptedTasks"],0)
                for bad in (None," ","\n"):
                    self.assertEqual(self.cf(fixture([task(valid,bad,classification)]))["counts"]["acceptedTasks"],0)
                t=task(valid,classification=classification)
                t["reviewEvidence"]["checks"]["figures"]=False
                self.assertEqual(self.cf(fixture([t]))["counts"]["acceptedTasks"],0)

    def test_pdf_machine_requires_independent_review(self):
        for mode in ('missing','same','changed','wrong-pdf','incomplete','false-bank','wrong-url'):
            with self.subTest(mode=mode):
                t=self.pdf_fixture()
                if mode=='missing':del t['reviewEvidence']
                elif mode=='same':t['reviewEvidence']['verifier']='extractor-a'
                elif mode=='changed':t['answer']['accepted']=['7']
                elif mode=='wrong-pdf':t['reviewEvidence']['pdfSha256']='c'*64
                elif mode=='incomplete':t['reviewEvidence']['checks']['figures']=False
                elif mode=='false-bank':t['memberships'][0]['title']='ФИПИ'
                else:t['sourceUrl']='https://example.invalid/task/guessed'
                self.assertEqual(self.cf(fixture([t]))['tasks'],[])
    def test_exact_record(self):
        result=self.cf(fixture())
        self.assertEqual(result["counts"]["acceptedTasks"],1)
        self.assertEqual(result["tasks"][0]["answer"],{"kind":"exact","accepted":["6"]})
        self.assertEqual(result["tasks"][0]["sourceId"],"example:alpha")
        self.assertNotIn("reviewStatus",result["tasks"][0])
    def test_missing_review_fails_closed(self):
        t=fixture_task();del t["reviewStatus"]
        out=self.cf(fixture([t]))
        self.assertEqual(out["tasks"],[]); self.assertEqual(out["quarantine"][0]["reason"],"REVIEW_REQUIRED")
    def test_same_id_unknown_union_is_quarantined_without_guessing(self):
        unknown=fixture_task("example:pdf-observation")
        unknown["memberships"]=[{"bankId":"bank-not-verified","title":"Банк не установлен (PDF)",
                                 "sourceRef":unknown["sourceUrl"]}]
        known=copy.deepcopy(unknown)
        known["memberships"]=[{"bankId":"confirmed","title":"ФИПИ","sourceRef":known["sourceUrl"]+"?bank=bank-fipi"}]
        # An independently explicit unknown remains valid, and repeating
        # that exact observation does not introduce a second membership.
        self.assertEqual(self.cf(fixture([unknown,copy.deepcopy(unknown)]))["counts"]["acceptedTasks"],1)
        for observations in ([unknown,known],[known,unknown]):
            out=self.cf(fixture(observations))
            self.assertEqual(out["tasks"],[])
            self.assertEqual(len(out["quarantine"]),2)
            self.assertEqual({q["reason"] for q in out["quarantine"]},{"INVALID_UNKNOWN_BANK"})
        another=copy.deepcopy(unknown)
        another["sourceUrl"]="https://example.invalid/tasks/another"
        another["memberships"][0]["sourceRef"]=another["sourceUrl"]
        out=self.cf(fixture([unknown,another]))
        self.assertEqual(out["tasks"],[])
        self.assertEqual({q["reason"] for q in out["quarantine"]},{"INVALID_UNKNOWN_BANK"})

    def test_multiple_bank_memberships_no_duplicate(self):
        t=fixture_task(); u=copy.deepcopy(t)
        u["memberships"]=[{"bankId":"synthetic-second","year":2026}]
        u["sourceUrl"]="https://example.invalid/tasks/alternate"
        out=self.cf(fixture([t,u]))
        self.assertEqual(len(out["tasks"]),1)
        memberships=out["tasks"][0]["memberships"]
        self.assertEqual({m["bankId"] for m in memberships},{"synthetic","synthetic-second"})
        self.assertEqual({m["sourceRef"] for m in memberships},{t["sourceUrl"],u["sourceUrl"]})
    def test_same_id_multiple_subtopics_preserved(self):
        t=fixture_task();u=copy.deepcopy(t)
        u["subtopic"]="Second topic"
        out=self.cf(fixture([t,u]))
        self.assertEqual(len(out["tasks"]),1)
        self.assertEqual({c["subtopic"] for c in out["tasks"][0]["classifications"]},{t["subtopic"],u["subtopic"]})
    def test_differing_content_same_id_quarantines_all(self):
        t=fixture_task();u=copy.deepcopy(t);u["answer"]["accepted"]=["7"]
        out=self.cf(fixture([t,u]))
        self.assertEqual(len(out["tasks"]),0); self.assertEqual(len(out["quarantine"]),2)
    def test_bad_duplicate_quarantines_valid_duplicate_too(self):
        t=fixture_task();u=copy.deepcopy(t);del u["solutions"]
        out=self.cf(fixture([t,u]))
        self.assertEqual(out["counts"]["acceptedTasks"],0)
        self.assertEqual({e["reason"] for e in out["quarantine"]},{"SOLUTION_MISSING_OR_AMBIGUOUS","SOURCE_ID_CONFLICT"})
    def test_formula_semantic_annotation_not_duplicate_html(self):
        data=fixture();t=data["tasks"][0]
        t["statement"]=r'<p class="source" style="color:red">Найдите <span class="katex"><span class="katex-mathml"><math><semantics><annotation encoding="application/x-tex">\frac{3}{2}</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">32</span></span>.</p><script>window.evil=1</script>'
        out=self.cf(data)
        self.assertEqual(out["tasks"][0]["statement"],[
            {"type":"text","text":"Найдите "},{"type":"math","latex":r"\frac{3}{2}","display":False},{"type":"text","text":"."}])
    def test_math_display(self):
        t=fixture_task()
        t["statement"]=r'<div class="katex-display"><span class="katex"><math><annotation encoding="application/x-tex">\sqrt{7}</annotation></math></span></div>'
        out=self.cf(fixture([t]))
        self.assertTrue(out["tasks"][0]["statement"][0]["display"])
    def test_math_missing_annotation_is_quarantined(self):
        t=fixture_task();t["statement"]='<span class="katex"><span class="katex-html" aria-hidden="true">2 3</span></span>'
        out=self.cf(fixture([t]));self.assertEqual(out["quarantine"][0]["reason"],"MATH_SOURCE_MISSING_OR_AMBIGUOUS")
    def test_math_ambiguous_annotation_is_quarantined(self):
        t=fixture_task();t["statement"]='<math><annotation encoding="application/x-tex">x</annotation><annotation encoding="application/x-tex">y</annotation></math>'
        out=self.cf(fixture([t]));self.assertEqual(out["quarantine"][0]["reason"],"MATH_SOURCE_MISSING_OR_AMBIGUOUS")
    def test_untrusted_tex_is_quarantined(self):
        t=fixture_task();t["statement"]=[{"type":"math","latex":r"\href{https://example.invalid}{x}"}]
        out=self.cf(fixture([t]));self.assertEqual(out["quarantine"][0]["reason"],"UNSAFE_LATEX")
    def test_formula_unbalanced_is_quarantined(self):
        t=fixture_task();t["statement"]=[{"type":"math","latex":r"\frac{3}{2"}]
        out=self.cf(fixture([t]));self.assertEqual(out["quarantine"][0]["reason"],"INVALID_LATEX")
    def test_table_not_flattened(self):
        t=fixture_task();t["statement"]="<table><tr><td>12</td></tr></table>"
        out=self.cf(fixture([t]));self.assertEqual(out["quarantine"][0]["reason"],"UNSUPPORTED_SEMANTIC_ELEMENT_TABLE")
    def test_raster_is_content_addressed_and_deduped(self):
        data=fixture();s=self.write_png(); data["assetMap"]={"exact-source-1":s,"exact-source-2":s}
        data["tasks"][0]["statement"].append({"type":"image","assetRef":"exact-source-1","alt":"Тестовая фигура"})
        data["tasks"][0]["solutions"][0]["blocks"].append({"type":"image","assetRef":"exact-source-2"})
        out=self.cf(data);self.assertEqual(out["counts"]["assets"],1)
        a=out["assets"][0];self.assertEqual(a["id"],s["sha256"]);self.assertEqual(a["sha256"],s["sha256"])
        self.assertEqual((self.output/a["file"]).read_bytes(),(self.assets/"synthetic.png").read_bytes())
        self.assertEqual(out["tasks"][0]["statement"][2]["assetId"],a["id"])
    def test_uncaptured_remote_image_never_requested(self):
        t=fixture_task();t["statement"]='<p>Тест</p><img src="https://example.invalid/private.png">'
        out=self.cf(fixture([t]));self.assertEqual(out["quarantine"][0]["reason"],"MISSING_ASSET")
    def test_asset_path_escape_is_rejected(self):
        data=fixture();data["assetMap"]={"escape":{"file":"../outside.png","mediaType":"image/png"}}
        data["tasks"][0]["statement"].append({"type":"image","assetRef":"escape"})
        out=self.cf(data);self.assertEqual(out["quarantine"][0]["reason"],"INVALID_ASSET_PATH")
    def test_asset_hash_mismatch(self):
        data=fixture();s=self.write_png();s["sha256"]="0"*64;data["assetMap"]={"a":s}
        data["tasks"][0]["statement"].append({"type":"image","assetRef":"a"})
        out=self.cf(data);self.assertEqual(out["quarantine"][0]["reason"],"ASSET_HASH_MISMATCH")
    def test_asset_content_mismatch(self):
        data=fixture();(self.assets/"bad.png").write_bytes(b"not an image")
        data["assetMap"]={"a":{"file":"bad.png","mediaType":"image/png"}}
        data["tasks"][0]["statement"].append({"type":"image","assetRef":"a"})
        out=self.cf(data);self.assertEqual(out["quarantine"][0]["reason"],"INVALID_RASTER")
    def test_manual_proof_no_guessed_answer(self):
        t=fixture_task();t["answer"]={"kind":"manual"};out=self.cf(fixture([t]))
        self.assertEqual(out["tasks"][0]["answer"],{"kind":"manual"})
    def test_choice_acceptance_requires_choices(self):
        t=fixture_task();t["answer"]={"kind":"choice","accepted":["6"],"choices":["5","7"]}
        out=self.cf(fixture([t]));self.assertEqual(out["quarantine"][0]["reason"],"INVALID_ANSWER")
    def test_theory_only_original_skill(self):
        data=fixture([])
        skill={"sourceId":"tas-original-skill:sample","sourceUrl":"https://example.invalid/reference","title":"Synthetic theory","category":"Test","exam":"ЕГЭ","subject":"Математика","theory":[{"type":"text","text":"Original explanation."}],"taskSourceIds":[]}
        data["skills"]=[skill]
        out=self.cf(data)
        self.assertEqual(len(out["skills"]),1)
        self.assertEqual(out["skills"][0]["taskSourceIds"],[])
        skill["taskSourceIds"]=["nonexistent"]
        self.assertEqual(self.cf(data)["skills"],[])
        skill["taskSourceIds"]=[];skill["theory"]=[]
        self.assertEqual(self.cf(data)["skills"],[])
    def test_static_solution_source_exact_evidence(self):
        def task(url="https://bank-zadach.ru/variants", collection="bank-zadach-static-100-parameters", key="param019"):
            t=self.pdf_fixture()
            t["sourceUrl"]=url
            t["memberships"][0]["sourceRef"]=url
            t["reviewEvidence"]["staticCollectionId"]=collection
            t["reviewEvidence"]["staticSourceKey"]=key
            t["reviewEvidence"]["recordSha256"]=convert.sha(convert.canonical({k:v for k,v in t.items() if k not in {"reviewStatus","reviewEvidence"}}))
            return t
        def data(t, provider="bank-zadach-pdf"):
            v=fixture([t]);v["source"]["provider"]=provider;return v
        valid=self.cf(data(task()))
        self.assertEqual(valid["counts"]["acceptedTasks"],1)
        self.assertEqual(valid["tasks"][0]["pdfEvidence"]["staticSourceKey"],"param019")
        self.assertEqual(self.cf(data(task(collection="bank-zadach-static-trigonometry-intensive",key="trig006")))["counts"]["acceptedTasks"],1)
        for t in (task(url="https://bank-zadach.ru/variants?x=1"),task(url="https://bank-zadach.ru/variants/"),task(url="https://example.invalid/variants"),
                  task(url="https://bank-zadach.ru:443/variants"),task(url="https://bank-zadach.ru/%76ariants"),
                  task(url="https://bank-zadach.ru/tasks/synthetic"),task(key="param000"),task(key="param021"),
                  task(key="param"+"1"*500),task(collection="bad"),task(collection="bank-zadach-static-trigonometry-intensive",key="param001")):
            self.assertEqual(self.cf(data(t))["counts"]["acceptedTasks"],0)
        self.assertEqual(self.cf(data(task(),provider="wrong-provider"))["counts"]["acceptedTasks"],0)
        for field in ("staticCollectionId","staticSourceKey","checks"):
            t=task();t["reviewEvidence"].pop(field)
            self.assertEqual(self.cf(data(t))["counts"]["acceptedTasks"],0)
        t=task();t["reviewEvidence"]["checks"]["math"]=False
        self.assertEqual(self.cf(data(t))["counts"]["acceptedTasks"],0)
        t=task();t["reviewEvidence"]["ordinal"]=2
        self.assertEqual(self.cf(data(t))["counts"]["acceptedTasks"],0)

    def test_provider_qualified_variant_refs_and_rejection(self):
        v={"sourceId":"syn-var","title":"TAS QA","exam":"ЕГЭ","subject":"Математика",
           "taskRefs":[{"provider":"synthetic-provider","sourceId":"example:alpha"},
                       {"provider":"bank-zadach-pdf","sourceId":"pdf:"+"a"*64+":1"}]}
        def data(x):
            d=fixture();d["variants"]=[x];return d
        out=self.cf(data(v))
        self.assertEqual(out["counts"]["acceptedVariants"],1)
        self.assertEqual(out["variants"][0]["taskRefs"],v["taskRefs"])
        self.assertNotIn("taskSourceIds",out["variants"][0])
        self.assertNotIn("sourceUrl",out["variants"][0])
        cases=[
            dict(v,taskSourceIds=["example:alpha"]),
            dict(v,taskRefs=[]),
            dict(v,taskRefs=[v["taskRefs"][0]]*2),
            dict(v,taskRefs=[{"provider":"bad..path","sourceId":"example:alpha"}]),
            dict(v,taskRefs=[{"provider":"x"*101,"sourceId":"example:alpha"}]),
            dict(v,taskRefs=[{"provider":"valid","sourceId":"x"*257}]),
            dict(v,taskRefs=[{"provider":"valid","sourceId":"A","revision":5}]),
            dict(v,taskRefs=[{"provider":"valid"}]),
            dict(v,taskRefs=[{"provider":"valid","sourceId":f"item:{i}"} for i in range(501)]),
            dict(v,exam="ОГЭ"),
        ]
        for bad in cases:
            self.assertEqual(self.cf(data(bad))["counts"]["acceptedVariants"],0)
        legacy=dict(v,sourceUrl="https://example.invalid/variant/1",taskSourceIds=["example:alpha"]);legacy.pop("taskRefs")
        self.assertEqual(self.cf(data(legacy))["counts"]["acceptedVariants"],1)
        legacy["subject"]="Физика"
        self.assertEqual(self.cf(data(legacy))["counts"]["acceptedVariants"],0)

    def test_skill_practice_reserved_bundle(self):
        sr={"provider":"bank-zadach","sourceId":"skill:one"}
        sid="tas-skill-practice:"+hashlib.sha256(b"bank-zadach\nskill:one").hexdigest()
        v={"sourceId":sid,"collectionId":sid,"collectionTitle":"Практика TAS по навыку",
           "title":"Практика TAS","exam":"ЕГЭ","subject":"Математика",
           "skillRef":sr,"taskRefs":[{"provider":"synthetic-provider","sourceId":"example:alpha"}]}
        def data(x,provider="tas-original"):
            d=fixture([]);d["source"]["provider"]=provider;d["variants"]=[x];return d
        self.assertEqual(self.cf(data(v))["variants"][0]["skillRef"],sr)
        for bad in [dict(v,sourceId="tas-skill-practice:"+"a"*64),dict(v,collectionId="ordinary"),
                    dict(v,sourceUrl="https://example.invalid"),dict(v,bankId="fake"),dict(v,minutes=1),
                    dict(v,skillRef={"provider":"bank-zadach","sourceId":"other"}),
                    dict(v,taskRefs=[{"provider":"a","sourceId":f"t:{i}"} for i in range(11)]),
                    dict(v,sourceId="ordinary",collectionId="ordinary")]:
            self.assertEqual(self.cf(data(bad))["counts"]["acceptedVariants"],0)
        self.assertEqual(self.cf(data(v,"bank-zadach"))["counts"]["acceptedVariants"],0)
        missing=dict(v);missing.pop("skillRef")
        self.assertEqual(self.cf(data(missing))["counts"]["acceptedVariants"],0)

    def test_variant_and_skill_reference_integrity(self):
        data=fixture()
        data["variants"]=[{"sourceId":"syn-var","sourceUrl":"https://example.invalid/variant/1","title":"Тест",
                          "exam":"ЕГЭ","subject":"Математика","taskSourceIds":["example:alpha"]},
                          {"sourceId":"bad-var","sourceUrl":"https://example.invalid/variant/2","title":"Тест",
                          "exam":"ЕГЭ","subject":"Математика","taskSourceIds":["missing"]}]
        data["skills"]=[{"sourceId":"syn-skill","sourceUrl":"https://example.invalid/skill/1","title":"Тест",
                        "exam":"ЕГЭ","subject":"Математика","category":"Пример",
                        "taskSourceIds":["example:alpha"],"theory":[{"type":"text","text":"Теория: тест."}]}]
        out=self.cf(data)
        self.assertEqual(len(out["variants"]),1);self.assertEqual(len(out["skills"]),1)
        self.assertEqual(out["quarantine"][0]["reason"],"VARIANT_MISSING_TASKS")
    def test_shared_stimulus_position_conflicts(self):
        a,b=fixture_task("syn-a"),fixture_task("syn-b")
        a.update(stimulusId="story",position=1);b.update(stimulusId="story",position=1)
        out=self.cf(fixture([a,b]))
        self.assertEqual(out["tasks"],[]);self.assertTrue(all(q["reason"]=="STIMULUS_POSITION_CONFLICT" for q in out["quarantine"]))
    def test_shared_stimulus_position_preserved(self):
        a,b=fixture_task("syn-a"),fixture_task("syn-b")
        a.update(stimulusId="story",position=1);b.update(stimulusId="story",position=2)
        out=self.cf(fixture([a,b]))
        self.assertEqual([x["position"] for x in out["tasks"]],[1,2])
    def test_atomic_no_replace(self):
        source=self.base/"source.json";source.write_text(json.dumps(fixture()),encoding="utf-8")
        dest=self.base/"fresh"
        counts=convert.write_package(source,self.assets,dest)
        self.assertEqual(counts["acceptedTasks"],1)
        previous=(dest/"manifest.json").read_bytes()
        with self.assertRaises(convert.Rejected): convert.write_package(source,self.assets,dest)
        self.assertEqual((dest/"manifest.json").read_bytes(),previous)
    def test_duplicate_json_keys_rejected(self):
        source=self.base/"source.json";source.write_text('{"schemaVersion":1,"schemaVersion":2}',encoding="utf-8")
        with self.assertRaises(convert.Rejected): convert.read_export(source)
    def test_source_url_secrets_rejected(self):
        t=fixture_task();t["sourceUrl"]="https://example.invalid/task?a=2&token=secret"
        out=self.cf(fixture([t]));self.assertEqual(out["quarantine"][0]["reason"],"INVALID_SOURCE_URL")
    def test_classification_aliases_preserved(self):
        a,b=fixture_task(),fixture_task()
        a["classifications"]=[{"exam":"ЕГЭ","subject":"Математика","number":6,"topic":"A","subtopic":"B"}]
        b["classifications"]=[{"exam":"ЕГЭ","subject":"Математика","number":7,"topic":"C","subtopic":"D"}]
        out=self.cf(fixture([a,b]));self.assertEqual(len(out["tasks"]),1);self.assertEqual(len(out["tasks"][0]["classifications"]),2)


class PdfProfileTests(unittest.TestCase):
    def test_marker_profile_distinguishes_math_digits(self):
        line={"text":"1","bbox":[55,110,62,124],"spans":[{"font":"CMUSerif-Roman","size":12}]}
        self.assertEqual(inspect_pdf.marker(line,595),1)
        line["spans"][0]["font"]="CMR12";self.assertIsNone(inspect_pdf.marker(line,595))
    def test_marker_profile_requires_left_gutter(self):
        line={"text":"1","bbox":[95,110,102,124],"spans":[{"font":"CMUSerif-Roman","size":12}]}
        self.assertIsNone(inspect_pdf.marker(line,595))
    def test_heading_profile(self):
        line={"text":"Ответ: 23","bbox":[42,110,140,124],"spans":[{"font":"CMUSerif-Bold","size":12}]}
        self.assertTrue(inspect_pdf.heading(line,595,"Ответ:"))
        line["spans"][0]["font"]="CMUSerif-Roman";self.assertFalse(inspect_pdf.heading(line,595,"Ответ:"))



class DataOnlyOdsTests(unittest.TestCase):
    setUp=ConverterTests.setUp
    tearDown=ConverterTests.tearDown
    cf=ConverterTests.cf
    CONTENT = """<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"><office:body><office:spreadsheet><table:table table:name="Data"><table:table-row><table:table-cell office:value-type="string"><text:p>Literal</text:p></table:table-cell><table:table-cell office:value-type="float" office:value="-42.5"><text:p>-42.5</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>"""
    MANIFEST = """<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>"""

    def ods(self, content=None, manifest=None, mime=convert.ODS_MIME, extra=None):
        import zipfile
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,"w") as archive:
            archive.writestr("mimetype",mime,compress_type=zipfile.ZIP_STORED)
            archive.writestr("content.xml",content or self.CONTENT,compress_type=zipfile.ZIP_DEFLATED)
            archive.writestr("META-INF/manifest.xml",manifest or self.MANIFEST,compress_type=zipfile.ZIP_DEFLATED)
            if extra:
                archive.writestr(extra,"payload")
        return buf.getvalue()

    def test_ods_exact_attachment_only(self):
        data=self.ods();convert.validate_ods_asset(data)
        path=self.assets/"data.ods";path.write_bytes(data);digest=hashlib.sha256(data).hexdigest()
        task=fixture_task();task["statement"].append({"type":"attachment","alt":"data.ods","assetRef":"ods"})
        f=fixture([task]);f["assetMap"]={"ods":{"file":"data.ods","mediaType":convert.ODS_MIME,"sha256":digest,"bytes":len(data)}}
        manifest=self.cf(f)
        self.assertEqual(len(manifest["tasks"]),1)
        self.assertEqual(manifest["assets"][0]["id"],digest)
        self.assertEqual((self.output/"assets"/(digest+".ods")).read_bytes(),data)
        for alt,kind in [("data.txt","attachment"),("data.ods","image"),("../data.ods","attachment"),("data.xlsx","attachment")]:
            bad=copy.deepcopy(f);bad["tasks"][0]["statement"][-1]={"type":kind,"alt":alt,"assetRef":"ods"}
            result=self.cf(bad);self.assertEqual(result["tasks"],[])

    def test_ods_rejects_invalid_and_non_exact_deflate_streams(self):
        import struct
        good=self.ods()
        u16=lambda b,p:struct.unpack_from("<H",b,p)[0]
        u32=lambda b,p:struct.unpack_from("<I",b,p)[0]
        def p32(b,p,v):struct.pack_into("<I",b,p,v)
        cd=u32(good,len(good)-6);c2=cd+46+u16(good,cd+28);c3=c2+46+u16(good,c2+28)
        l2=u32(good,c2+42);l3=u32(good,c3+42);start=l2+30+u16(good,l2+26)
        invalid=bytearray(good);invalid[start]=0x07
        def changed_tail(removed,tail):
            delta=len(tail)-removed;v=bytearray(good[:l3-removed]+tail+good[l3:])
            p32(v,l2+18,u32(good,l2+18)+delta)
            p32(v,c2+delta+20,u32(good,c2+20)+delta)
            p32(v,c3+delta+42,l3+delta)
            p32(v,len(v)-6,cd+delta)
            return bytes(v)
        with self.assertRaises(convert.Rejected):convert.validate_ods_asset(bytes(invalid))
        with self.assertRaises(convert.Rejected):convert.validate_ods_asset(changed_tail(0,b"opaque-tail"))
        with self.assertRaises(convert.Rejected):convert.validate_ods_asset(changed_tail(1,b""))

    def test_ods_rejects_active_complex_and_malformed(self):
        bad=[
            self.ods(content=self.CONTENT.replace("<office:body>","<office:scripts/><office:body>")),
            self.ods(content=self.CONTENT.replace('office:value-type="float"','table:formula="of:=1+1" office:value-type="float"')),
            self.ods(content=self.CONTENT.replace('office:value-type="float"','table:number-columns-repeated="100000" office:value-type="float"')),
            self.ods(content=self.CONTENT.replace('office:value-type="float"','xlink:href="https://example.invalid" xmlns:xlink="http://www.w3.org/1999/xlink" office:value-type="float"')),
            self.ods(content=self.CONTENT.replace('office:value="-42.5"','office:value="NaN"')),
            self.ods(content=self.CONTENT.replace("<text:p>Literal</text:p>","<text:p>"+("x"*1000000)+"</text:p>")),
            self.ods(content=self.CONTENT.replace("<office:body>","<?danger exec?><office:body>")),
            self.ods(content=self.CONTENT.replace("<office:body>","<office:binary-data>payload</office:binary-data><office:body>")),
            self.ods(content=self.CONTENT.replace("<office:document-content","<!DOCTYPE a [<!ENTITY x SYSTEM 'file:///etc/passwd'>]><office:document-content")),
            self.ods(manifest=self.MANIFEST.replace("content.xml","../content.xml")),
            self.ods(mime="application/vnd.oasis.opendocument.text"),
            self.ods(extra="settings.xml"),self.ods(extra="Basic/script.xml"),self.ods(extra="../escape"),
            self.ods()+b"junk",self.ods()[:-1],
        ]
        for data in bad:
            with self.assertRaises(convert.Rejected):convert.validate_ods_asset(data)
        corrupt=bytearray(self.ods());corrupt[45]^=1
        with self.assertRaises(convert.Rejected):convert.validate_ods_asset(bytes(corrupt))

class OrderedTableTests(unittest.TestCase):
    setUp = ConverterTests.setUp
    tearDown = ConverterTests.tearDown
    cf = ConverterTests.cf

    @staticmethod
    def answer(tables=None, columns=2, max_rows=3, **spec):
        return {"kind":"ordered-table","spec":{"columns":columns,"maxRows":max_rows,**spec},
                "acceptedTables":tables if tables is not None else [[["row 2","−7"],["row 1"," 5 "]]]}

    def test_ordered_table_preserves_source_rows_cells_alternatives_and_scalar_contract(self):
        tables = [[["row 2","−7"],["row 1"," 5 "]],
                  [["row 1"," 5 "],["row 2","−7"]],
                  [["row 2"," 5 "],["row 1","−7"]]]
        raw = self.answer(tables, requiredRows=2)
        task = fixture_task(); task["answer"] = raw
        before = copy.deepcopy(raw)
        out = self.cf(fixture([task]))
        self.assertEqual(out["quarantine"], [])
        self.assertEqual(out["tasks"][0]["answer"], before)
        self.assertEqual(task["answer"], before)
        self.assertEqual(convert.normalize_answer(self.answer(requiredRows=None))["spec"], {"columns":2,"maxRows":3})
        self.assertEqual(convert.normalize_answer({"kind":"exact","accepted":["z","a","a"]}),{"kind":"exact","accepted":["a","z"]})
        self.assertEqual(convert.normalize_answer({"kind":"choice","accepted":["b"],"choices":["b","a"]}),{"kind":"choice","accepted":["b"],"choices":["b","a"]})
        self.assertEqual(convert.normalize_answer({"kind":"manual"}),{"kind":"manual"})

    def test_ordered_table_exact_normalized_duplicate_only(self):
        for first,second in [(" −7 ","-7"),("е\u0308","ё"),(" A ","A"),("x\u00a0","x")]:
            with self.subTest(first=first,second=second):
                with self.assertRaises(convert.Rejected):
                    convert.normalize_answer(self.answer([[[first]],[[second]]],columns=1))
        # Case, punctuation, numeric spelling, spaces *inside* cells, row order
        # and column pairing remain exact rather than inferred equivalents.
        values = ["A","a","1,0","1.0","1 2","12"]
        tables = [[[v]] for v in values]
        self.assertEqual(convert.normalize_answer(self.answer(tables,columns=1))["acceptedTables"],tables)
        # Repeated row/cell values within one table may be legitimate.
        repeated=[[["A","A"],["A","A"]]]
        self.assertEqual(convert.normalize_answer(self.answer(repeated))["acceptedTables"],repeated)

    def test_ordered_table_rejects_malformed_and_mixed_fields(self):
        invalid = [
            self.answer([]),self.answer([[]]),self.answer([[["a"]]]),
            self.answer([[["a","b"],["c"]]]),self.answer([[["a","b","c"]]]),
            self.answer([[["a","b"]]],requiredRows=2),self.answer(requiredRows=4),
            self.answer(requiredRows=True),self.answer(requiredRows=0),self.answer(columns=0),
            self.answer(columns=True),self.answer(columns=9),self.answer(max_rows=0),self.answer(max_rows=51),
            self.answer(max_rows=False),self.answer([[["x","y"]]]*17),
            self.answer([[["x","y"]]*4]),self.answer([["not a row"]]),self.answer("encoded"),
            self.answer([[["","b"]]]),self.answer([[[" \u00a0","b"]]]),self.answer([[["a\t","b"]]]),
            self.answer([[["a\r","b"]]]),self.answer([[["a\n","b"]]]),self.answer([[["a\x85","b"]]]),
            self.answer([[["a\x00","b"]]]),self.answer([[["a\ufffd","b"]]]),self.answer([[["a\ud800","b"]]]),
            self.answer([[[1,"b"]]]),self.answer([[[None,"b"]]]),self.answer([[[True,"b"]]]),
            self.answer(columns="2"),self.answer(titles=["A","B"]),
            {**self.answer(),"accepted":[]},{**self.answer(),"choices":None},
            {"kind":"ordered-table","acceptedTables":[[["x"]]]},
            {"kind":"ordered-table","spec":[],"acceptedTables":[[["x"]]]},
            {"kind":"exact","accepted":["x"],"spec":{"columns":1,"maxRows":1}},
            {"kind":"manual","acceptedTables":[[["x"]]]},
            {"kind":"choice","accepted":["x"],"choices":["x","y"],"acceptedTables":[[["x"]]]},
        ]
        for value in invalid:
            with self.subTest(value=repr(value)[:150]):
                with self.assertRaises(convert.Rejected):
                    convert.normalize_answer(value)
        # The converter quarantines an invalid structured task rather than
        # accidentally accepting a flattened answer or aborting the import.
        task=fixture_task(); task["answer"]=self.answer([[["x"]]])
        out=self.cf(fixture([task]))
        self.assertEqual(out["tasks"],[]); self.assertEqual(len(out["quarantine"]),1)

    def test_ordered_table_utf16_and_total_raw_limits(self):
        one=self.answer([[["😀"*64]]],columns=1)
        self.assertEqual(convert.normalize_answer(one)["acceptedTables"],one["acceptedTables"])
        for value in ["😀"*65,"x"*129]:
            with self.assertRaises(convert.Rejected):
                convert.normalize_answer(self.answer([[[value]]],columns=1))
        # Exactly 8,000 UTF-16 code units across cells, including astral/code-unit cases.
        table=[["😀"*40]*8 for _ in range(12)]+[["😀"*40]*4+["x"]*4]
        table[-1]=["😀"*20]*8
        self.assertEqual(sum(len(v.encode("utf-16-le"))//2 for row in table for v in row),8000)
        valid=self.answer([table],columns=8,max_rows=50)
        self.assertEqual(convert.normalize_answer(valid)["acceptedTables"],[table])
        bad=copy.deepcopy(valid);bad["acceptedTables"][0][-1][-1]+="x"
        with self.assertRaises(convert.Rejected): convert.normalize_answer(bad)
        max_rows=self.answer([[["x"] for _ in range(50)]],columns=1,max_rows=50,requiredRows=50)
        self.assertEqual(len(convert.normalize_answer(max_rows)["acceptedTables"][0]),50)
        max_alternatives=self.answer([[[str(i)]] for i in range(16)],columns=1)
        self.assertEqual(len(convert.normalize_answer(max_alternatives)["acceptedTables"]),16)


if __name__ == "__main__":
    unittest.main()
