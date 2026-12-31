"""Verify the reviewed formative fixture, its source pins and mathematical assertions.

The reducer handles a finite authored model, not arbitrary mathematical proof checking.
Run from the checkout with the pinned source commit locally available.
"""
import json
from fractions import Fraction as F
from itertools import permutations
from pathlib import Path
import re
import subprocess

from verify_studio_knowledge_fixture import ray, solve, option_set, normalized

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "platform/test-fixtures/studio-error-detective-oge.json"


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True)


def pinned(commit, path, digest):
    spec = commit + ":" + path
    assert git("rev-parse", spec).strip() == digest, spec
    return json.loads(git("show", spec))


def latex_parts(text):
    return re.findall(r"\$([^$]*)\$", text)


def expression(text):
    s = normalized(text)
    if re.fullmatch(r"[+-]?\d+", s):
        return F(s)
    m = re.fullmatch(r"(-?)(\d+)\^\{?(-?\d+)\}?", s)
    if m:
        return (-1 if m[1] else 1) * F(int(m[2])) ** int(m[3])
    m = re.fullmatch(r"\\frac\{(\d+)\}\{(\d+\^\{?-?\d+\}?)\}", s)
    if m:
        return F(int(m[1])) / expression(m[2])
    m = re.fullmatch(r"(\d+)\+\((-?\d+)\)", s)
    if m:
        return F(int(m[1]) + int(m[2]))
    raise AssertionError(f"Unverified expression: {s}")


def equation(text):
    left, right = text.split("=")
    return expression(left) == expression(right)


def in_ray(value, solution):
    low, low_closed, high, high_closed = solution
    return (low is None or value > low or low_closed and value == low) and (
            high is None or value < high or high_closed and value == high)


def token_label(label):
    return normalized(label.strip("$"))


def accepted_sequences(case, n):
    tokens = case["repairTokens"]
    labels = {row["id"]: token_label(row["label"]) for row in tokens}
    matches = set()
    length = 5 if case["id"] == "case-c" else 3
    for ids in permutations(labels, length):
        seq = [labels[i] for i in ids]
        if case["id"] == "case-a":
            if seq[1] in (">", "<", "≥", "≤") and seq[0] != "x" and seq[2] == "x" and re.fullmatch(r"-?\d+", seq[0]):
                result = ray("".join(seq)) == n
            elif seq[1] in (">", "<", "≥", "≤") and seq[0] == "x" and re.fullmatch(r"-?\d+", seq[2]):
                result = ray("".join(seq)) == n
            else:
                result = False
        elif case["id"] == "case-b":
            # The prompt fixes the reciprocal on the left of the equality.
            result = seq[0] == r"\frac{1}{2^7}" and seq[1] == "=" and seq[2] not in ("=", r"\frac{1}{2^7}") \
                     and expression(seq[2]) == expression(seq[0])
        elif case["id"] == "case-c":
            result = seq[0] == r"\{" and seq[2] == ";" and seq[4] == r"\}" and \
                     all(re.fullmatch(r"-?\d+", x) for x in (seq[1], seq[3])) and {int(seq[1]), int(seq[3])} == n
        else:
            assert case["id"] == "case-d"
            result = seq[0] == "S" and seq[1] == "=" and seq[2] == r"\emptyset" and n == ()
        if result:
            matches.add(ids)
    return matches


def verify_case(case, ref, raw, native, review, rubric):
    assert case["statement"] == native["statement"]
    assert raw["sourceId"] == ref["sourceId"] and raw["acceptedAnswers"] == ref["sourceAnswers"]
    assert not review.get("sourceIssue") and review.get("scoringSafe", True)
    ids = [row["id"] for row in case["steps"]]
    parts = [latex_parts(row["label"]) for row in case["steps"]]
    source_math = latex_parts(native["statement"])[0]

    if case["id"] == "case-a":
        expected = ray(source_math)
        assert expected == (F(-2), False, None, False)
        # Each asserted solution ray is compared independently with the original.
        valid = [ray(p[0]) == expected for p in parts[:3]]
        assert parts[3] == ["x=0", "-3<7"] and "подходит" in case["steps"][3]["label"]
        valid.append(in_ray(F(0), expected) and -3 < 7)
        original = (expected,)
        assert [str(i+1) for i, op in enumerate(native["choices"]) if option_set(op) == original] == raw["acceptedAnswers"]
        assert rubric["errorTypeId"] == "c3"
        assert case["errorTypes"][2]["label"] == "Не изменено направление неравенства при делении на отрицательное число."
    elif case["id"] == "case-b":
        left, right = source_math.split(r"\cdot")
        assert expression(left) * expression(right) == F(raw["answer"]) == 16
        valid = [equation(p[0]) for p in parts]
        expected = expression(right)
        assert expected == F(1,128) and parts[1][0].startswith(r"\frac{1}{2^7}=")
        assert rubric["errorTypeId"] == "c1"
        assert case["errorTypes"][0]["label"] == "Не изменён знак показателя при переходе к обратной степени."
    elif case["id"] == "case-c":
        # Exact source and step forms are intentionally narrow. Factoring
        # x^2-5x = x(x-5) gives one root per factor, and evaluating verifies both.
        assert normalized(source_math) == "x^2=5x"
        roots = {0, 5}
        assert all(x*x == 5*x for x in roots)
        assert (F(raw["answer"]),) == (min(roots),)
        assert parts[0] == ["x^2-5x=0"] and parts[1] == ["x(x-5)=0"]
        assert parts[2] == ["x=5"] and "единственный" in case["steps"][2]["label"]
        assert parts[3] == ["x=0"] and "равны нулю" in case["steps"][3]["label"]
        valid = [True, True, roots == {5}, 0*0 == 5*0]
        expected = roots
        assert rubric["errorTypeId"] == "c2"
        assert case["errorTypes"][1]["label"] == "Не проверена вторая возможность, когда произведение равно нулю."
    else:
        assert case["id"] == "case-d"
        first, second = source_math.removeprefix(r"\begin{cases}").removesuffix(r"\end{cases}").split(r"\\")
        assert ray(first) == (None, False, F(4), False)
        assert ray(second) == (F(5), False, None, False)
        valid = [all(ray(p) == ray(first) for p in parts[0]), all(ray(p) == ray(second) for p in parts[1])]
        assert parts[2] == ["x=5"] and "не выполняется первое" in case["steps"][2]["label"]
        valid.append(not in_ray(F(5), ray(first)))
        expected = solve(native["statement"])
        valid.append(option_set(parts[3][0]) == expected)
        assert expected == ()
        assert [str(i+1) for i, op in enumerate(native["choices"]) if option_set(op) == expected] == raw["acceptedAnswers"]
        assert rubric["errorTypeId"] == "c3"
        assert case["errorTypes"][2]["label"] == "За решение системы принят промежуток между границами без пересечения множеств."

    assert [id for id, passed in zip(ids, valid) if not passed] == [rubric["errorStepId"]]
    assert accepted_sequences(case, expected) == {tuple(a) for a in rubric["acceptedRepairs"]}, case["id"]


def main():
    data = json.loads(FIXTURE.read_text())
    assert data["fixtureVersion"] == 1 and data["distribution"].startswith("synthetic-ci-only;")
    source = data["source"]; commit = source["commit"]
    bank = {}
    reviews = {}
    for bank_ref in source["banks"]:
        n = bank_ref["number"]
        bank[n] = {q["id"]: q for q in pinned(commit, bank_ref["path"], bank_ref["blob"])}
        reviews[n] = pinned(commit, bank_ref["verificationPath"], bank_ref["verificationBlob"])[str(n)]["examples"]
    edition = pinned(commit, source["nativeEdition"]["path"], source["nativeEdition"]["blob"])
    rubrics = {r["caseId"]: r for r in data["definition"]["rubrics"]}
    refs = {r["caseId"]: r for r in data["caseSources"]}
    cases = data["definition"]["cases"]
    assert len(cases) == len(rubrics) == len(refs) == 4
    for case in cases:
        key = case["id"]; ref = refs[key]; n = ref["number"]; id = ref["taskId"]
        assert ref["revision"] == commit
        verify_case(case, ref, bank[n][id], edition[str(n)][id], reviews[n][id], rubrics[key])
    print("PASS: 4 exact source cards, all 16 draft steps, four specific error types and every accepted ordered repair")


if __name__ == "__main__":
    main()
