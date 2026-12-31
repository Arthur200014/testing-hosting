"""Check the real OGE-13 rehearsal cards against their exact repo revisions and by solving them.
Run in a checkout with the fixture's pinned commit: python3 platform/tests/verify_studio_knowledge_fixture.py.
No external access, grading or publication; Python standard library only.
"""
import json
from fractions import Fraction
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "platform/test-fixtures/studio-knowledge-oge13.json"
PART = re.compile(r"[+-]?(?:(?:\d+(?:\.\d+)?)?x|\d+(?:\.\d+)?)")


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True)


def read_pinned(source, kind):
    spec = source["commit"] + ":" + source[kind + "Path"]
    assert git("rev-parse", spec).strip() == source[kind + "Blob"], spec
    return json.loads(git("show", spec))


def polynomial(text):
    tokens = PART.findall(text)
    assert "".join(tokens) == text, text
    coefficients = {"x": Fraction(0), "constant": Fraction(0)}
    for term in tokens:
        if term.endswith("x"):
            value = term[:-1]
            coefficients["x"] += Fraction({"": "1", "+": "1", "-": "-1"}.get(value, value))
        else:
            coefficients["constant"] += Fraction(term)
    return coefficients["x"], coefficients["constant"]


def normalized(text):
    return re.sub(r"\s+", "", text).replace("{,}", ".").replace(r"\le", "≤").replace(r"\ge", "≥")


def ray(expression):
    left, relation, right = re.split(r"([<≤>≥])", normalized(expression))
    a1, b1 = polynomial(left)
    a2, b2 = polynomial(right)
    a, b = a1-a2, b2-b1
    assert a != 0
    boundary = b/a
    closed = relation in "≤≥"
    leftward = (relation in "<≤") == (a > 0)
    return (None, False, boundary, closed) if leftward else (boundary, closed, None, False)


def intersection(a, b):
    a0, ai, a1, aj = a
    b0, bi, b1, bj = b
    low, low_closed = (b0, bi) if a0 is None or b0 is not None and b0 > a0 else (a0, ai)
    high, high_closed = (b1, bj) if a1 is None or b1 is not None and b1 < a1 else (a1, aj)
    if a0 == b0:
        low_closed = ai and bi
    if a1 == b1:
        high_closed = aj and bj
    if low is not None and high is not None and (low > high or low == high and not (low_closed and high_closed)):
        return ()
    return ((low, low_closed, high, high_closed),)


def solve(statement):
    expression = re.search(r"\$(.+)\$", statement).group(1)
    if not expression.startswith(r"\begin{cases}"):
        return (ray(expression),)
    e1, e2 = expression.removeprefix(r"\begin{cases}").removesuffix(r"\end{cases}").split(r"\\")
    return intersection(ray(e1), ray(e2))


def option_set(text):
    if text == "нет решений":
        return ()
    cleaned = normalized(text).strip("$").replace(r"\,", "")
    result = []
    for interval in cleaned.split(r"\cup"):
        assert interval[0] in "([" and interval[-1] in ")]"
        low, high = interval[1:-1].split(";")
        result.append((None if low == r"-\infty" else Fraction(low), interval[0] == "[",
                       None if high == r"+\infty" else Fraction(high), interval[-1] == "]"))
    return tuple(result)


def main():
    data = json.loads(FIXTURE.read_text())
    source = data["source"]
    assert data["fixtureVersion"] == 1
    assert data["distribution"].startswith("synthetic-ci-only;")
    cards = {card["id"]: card for card in read_pinned(source, "bank")}
    editions = read_pinned(source, "edition")["13"]
    reviewed = read_pinned(source, "verification")["13"]["examples"]
    skills = {(skill["id"], skill["version"]) for skill in data["skills"]}
    expected = {"OGE-13.1", "OGE-13.1.1", "OGE-13.1.2", "OGE-13.3", "OGE-13.3.1", "OGE-13.3.2"}
    assert len(skills) == 2 and len(data["tasks"]) == len(expected)
    for pos, task in enumerate(data["tasks"], 1):
        id = task["taskId"]
        expected.remove(id)
        card, edition, review = cards[id], editions[id], reviewed[id]
        assert task["revision"] == source["commit"] and card["sourceId"] == task["sourceId"]
        assert task["lessonOrder"] == pos and (task["skillId"], task["skillVersion"]) in skills
        assert review["verification"] == "checked" and not review.get("sourceIssue")
        assert task["statement"] == edition["statement"]
        options = task["options"]
        assert [o["id"] for o in options] == ["1", "2", "3", "4"]
        assert [o["text"] for o in options] == edition["choices"]
        possible = [option_set(o["text"]) for o in options]
        assert len(set(possible)) == 4
        calculated = [o["id"] for o, s in zip(options, possible) if s == solve(task["statement"])]
        assert calculated == [task["acceptedOptionId"]] == card["acceptedAnswers"]
        assert all(o["feedback"] and (("misconception" in o) != (o["id"] in calculated)) for o in options)
        assert task["rule"] and len(task["hints"]) == 2 and len(task["solution"]) >= 2
    assert not expected
    print("PASS: 6 exact source cards, 2 versioned skills, 24 options, 6 independently solved keys")


if __name__ == "__main__":
    main()
