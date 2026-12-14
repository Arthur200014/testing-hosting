#!/usr/bin/env python3
"""Read-only admission for the existing hosted browser job; not a release verdict."""
import argparse
import importlib.util
import pathlib
import sys
import time


def load_verifier():
    path = pathlib.Path(__file__).with_name('verify-release.py')
    spec = importlib.util.spec_from_file_location('hosted_board_readonly_verify', path)
    verifier = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(verifier)
    fetch = verifier.fetch

    def strict_ready(origin, route):
        status, source, commit, body = fetch(origin, route)
        if route == '/health/ready' and body.strip() != b'Healthy':
            status = 0
        return status, source, commit, body

    verifier.fetch = strict_ready
    return verifier


def verified_snapshot(verifier, report, commit, source):
    rows = report['checks']
    manifest = [('/health/version', 200), *((path, status) for path, status, _ in verifier.CHECKS), ('/health/version', 200)]
    if report['expectedCommit'] != commit or report['expectedSource'] != source or len(manifest) != 9:
        return None
    if [(r['path'], r['http']) for r in rows] != manifest:
        return None
    if not all(r['pass'] is True and r['sourceMatches'] is True for r in rows):
        return None
    if report['result'] == 'PASS' and report['observedCommit'] == commit:
        return 'COMMIT_AND_SOURCE'
    if report['result'] == 'SOURCE_MATCH_COMMIT_UNVERIFIED' and report['observedCommit'] is None:
        return 'SOURCE_ONLY_COMMIT_UNVERIFIED'
    return None


def wait_for_stable(probe, classify, interval=time.sleep, attempts=8):
    previous = None
    for attempt in range(attempts):
        observed = classify(probe())
        if observed is not None and observed == previous:
            return observed
        previous = observed
        if attempt + 1 < attempts:
            interval(8)
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--commit', required=True)
    parser.add_argument('--source', required=True)
    args = parser.parse_args()
    verifier = load_verifier()
    mode = wait_for_stable(
        lambda: verifier.verify(verifier.ORIGIN, args.commit, args.source),
        lambda report: verified_snapshot(verifier, report, args.commit, args.source),
    )
    if mode is None:
        print('BLOCKED: hosted release did not have two consecutive exact-source readiness snapshots; no browser started')
        return 1
    print(f'ADMITTED: {mode}; 2 consecutive exact-source snapshots x 9 probes; not a release verdict')
    return 0


if __name__ == '__main__':
    sys.exit(main())
