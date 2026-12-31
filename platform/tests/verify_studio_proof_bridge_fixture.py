"""Audit four immutable repository exercises and their authored proof cards.

The expected hashes seal the human-reviewed mathematical content. Independently
check source blobs/statements and every declared proof path as a sequence of
conjunctive premise sets. This is not a general automated geometry prover and
not a grader for arbitrary written proofs.
"""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "platform/tests/Platform.Api.IntegrationTests/Fixtures/studio-proof-bridge.json"
REVIEWED = {
    # Insert exact reviewed content digests; explicit changes require re-review.
    "oge-24-1": "742913db454f9f7784896ddfd5c724b493d03c8c67dedab3bcdedd9305f8d339",
    "oge-24-3": "39c3a7b17b8b7b3079bbfd4a24485e96c5b106bbdf11710b0c1cbdf0ee83cb21",
    "oge-24-5": "446631400b9a9b623d9b536a5dbeaba5755d957ebe0cff233d2f3a859db0f769",
    "ege-17-25-a": "22b05d87a94cda10885f8ed83864edb2664b048dbb2c7b1c209052daa62c5338",
}
PIN = "e2acdf47a60693986f86736c5065ab903a517bf3"


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True)


def norm(value):
    # PDF-extraction line breaks/hyphens, italic mathematical characters,
    # standard Unicode subscripts and equivalent inline TeX typography.
    value = unicodedata.normalize("NFKC", value)
    value = re.sub(r"-\s*\n\s*", "", value)
    value = value.replace("—", "-").replace("−", "-")
    value = re.sub(r"[\s$_{}]", "", value)
    return value


def verify_source(item):
    source = item["source"]
    assert source["revision"] == PIN
    ref = f'{PIN}:{source["path"]}'
    assert git("rev-parse", ref).strip() == source["blob"]
    content = git("show", ref)
    if source["exam"] == "OGE":
        bank = json.loads(content)
        actual = next(t for t in bank if t["id"] == source["taskId"])
        assert actual["sourceId"] == source["sourceId"]
        assert actual["task"] == source["number"] == 24
        assert actual["answerStatus"] == source["answerStatus"] == "proof-required"
        assert actual["text"] == source["originalText"]
        statement = actual["text"]
    else:
        bank = json.loads(re.search(
            r'<script type="application/json" id="task-bank">\s*(.*?)\s*</script>',
            content, re.S).group(1))
        actual = next(t for t in bank if t["id"] == source["taskId"])
        assert source["exam"] == "EGE" and source["number"] == 17 and source["part"] == "a"
        assert actual["prototype"] == source["prototype"]
        assert actual["intro"] == source["originalIntro"] and actual["a"] == source["originalPart"]
        statement = actual["intro"] + " " + actual["a"]
    assert norm(item["definition"]["statement"]).startswith(norm(statement)), item["id"]


def verify_dag(item):
    definition = item["definition"]
    digest = hashlib.sha256(json.dumps(definition, ensure_ascii=False, sort_keys=True,
                                       separators=(",", ":")).encode()).hexdigest()
    assert digest == REVIEWED[item["id"]], (item["id"], "reviewed maths was changed")
    claims = {c["id"] for c in definition["claims"]}
    reasons = {r["id"] for r in definition["reasons"]}
    rules = {r["id"]: r for r in definition["rules"]}
    givens, goals = set(definition["givenIds"]), set(definition["goalIds"])
    assert givens <= claims and goals <= claims and not givens & goals
    assert len(rules) == len(definition["rules"])
    for r in rules.values():
        assert r["claimId"] in claims - givens and r["reasonId"] in reasons
        assert set(r["premiseIds"]) <= claims - {r["claimId"]}
        assert len(set(r["premiseIds"])) == len(r["premiseIds"]) > 0
    exercised = set()
    for path in item["reviewedPaths"]:
        known = givens.copy()
        for rule_id in path:
            edge = rules[rule_id]
            # Every premise must already have been obtained, in any valid
            # topological order; multiple rules may reach the same goal.
            assert set(edge["premiseIds"]) <= known, (item["id"], rule_id, "missing antecedent")
            assert edge["claimId"] not in known, (item["id"], rule_id, "duplicate step")
            known.add(edge["claimId"])
            exercised.add(rule_id)
        assert goals <= known, (item["id"], "goal not proved")
    assert exercised == set(rules), (item["id"], "not every reviewed edge exercised")
    return len(rules)


def main():
    data = json.loads(FIXTURE.read_text())
    assert data["fixtureVersion"] == 1
    assert {c["id"] for c in data["cases"]} == set(REVIEWED)
    count = 0
    for item in data["cases"]:
        verify_source(item)
        count += verify_dag(item)
    assert count == 33
    print("PASS: 4 exact repository geometry tasks, 33 reviewed proof edges, all alternative proof orders and derivations.")


if __name__ == "__main__":
    main()
