#!/usr/bin/env python3
"""Summarize only the bounded profile's explicit measurement, never infer an SLO."""
import json
import pathlib
import sys


def main():
    if len(sys.argv) != 3:
        raise SystemExit("expected fixture log and markdown destination")
    marker = "SA14_MIXED_PROFILE "
    rows = []
    for line in pathlib.Path(sys.argv[1]).read_text().splitlines():
        if marker in line:
            rows.append(json.JSONDecoder().raw_decode(line.split(marker, 1)[1])[0])
    if len(rows) != 1:
        raise SystemExit(f"Expected exactly one completed bounded profile; got {len(rows)}")
    report = rows[0]
    if report["concurrentClients"] != 8 or report["confirmedNumericReceipts"] != 4 or report["confirmedStudioReceipts"] != 2 or report["officialGradeWrites"] != 0:
        raise SystemExit("Unexpected fixture or durable receipt counts")
    phases = [report["baseline"], report["concurrent"]]
    if any(p["httpReads"] != 160 or p["errors"] != 0 or len(p["groups"]) != 4 for p in phases):
        raise SystemExit("Unexpected HTTP sample counts or errors")
    if phases[0]["workers"]["samples"] != 0 or phases[1]["workers"]["samples"] != 6:
        raise SystemExit("Unexpected worker sample counts")
    out = ["# SA-14 bounded synthetic profile", "", report["fixture"], "",
           "8 concurrent clients sharing 2 distinct teacher identities; 5 iterations each; 160 HTTP reads per phase.", "",
           "| Phase / operation | Samples | p50 ms | p95 ms | p99 ms | total response bytes |",
           "|---|---:|---:|---:|---:|---:|"]
    for phase in phases:
        for group in phase["groups"]:
            timing = group["timing"]
            if timing["samples"] != 40:
                raise SystemExit("Unexpected per-operation sample count")
            out.append(f"| {phase['name']} / {group['operation']} | {timing['samples']} | {timing['p50Ms']:.2f} | {timing['p95Ms']:.2f} | {timing['p99Ms']:.2f} | {group['responseBytes']} |")
    out.extend(["", "| Phase | Wall ms | CPU ms (testhost) | RSS GiB max sampled | DB samples | DB connections max | DB active max | DB lock waits max |",
                "|---|---:|---:|---:|---:|---:|---:|---:|"])
    for phase in phases:
        db = phase["postgres"]
        proc = phase["process"]
        out.append(f"| {phase['name']} | {phase['elapsedMs']:.2f} | {proc['cpuMs']:.2f} | {proc['maxWorkingSetBytes']/2**30:.3f} | {db['samples']} | {db['maxConnections']} | {db['maxActive']} | {db['maxLockWaits']} |")
    worker = phases[1]["workers"]
    out.extend(["", f"Durable worker: {worker['samples']} runs; median {worker['p50Ms']:.2f} ms, maximum {worker['maximumMs']:.2f} ms (p95/p99 equal or near maximum at n=6). 4 numeric + 2 Studio receipts; zero external cost, zero official grade writes; 0 HTTP errors.",
                "", f"Fixture API configured pool max={report['apiFixturePoolMax']}; separate worker pool max={report['workerFixturePoolMax']}; 1 unpooled sampling connection. **These are fixture values, not Timeweb settings.**",
                "", "CPU = testhost TotalProcessorTime delta during workload, includes ASP.NET Core/EF/test harness and monitor; RSS = maximum Process.WorkingSet64 sampled about every 30 ms; DB counts = sampled pg_stat_activity client backends in isolated database including monitor and idle pools (not a hard peak or proof of no transient locks). HTTP time includes in-process TestServer send/read, excludes real WAN/TLS. Workload wall excludes sampler startup/shutdown. Worker uses deterministic fixture evaluator without child launch. Media is control-plane unavailable-state check only; actual WebRTC FPS/jitter/TURN/egress and production capacity NOT measured.",
                "", "Small n (40 per route, 6 worker runs) means p99 is effectively the maximum. No throughput/SLO or production sizing claim. Do not tune from this sample unless a repeatable, isolated bottleneck is demonstrated."])
    pathlib.Path(sys.argv[2]).write_text("\n".join(out) + "\n")


if __name__ == "__main__":
    main()
