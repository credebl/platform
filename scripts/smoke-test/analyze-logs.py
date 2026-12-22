#!/usr/bin/env python3
"""Classifies the per-service logs written by run-smoke.sh and prints a markdown report.

For each service: container state, /health/ready result, the dependency lines it logged, and any error lines.
Exit code 1 if any service is not running/healthy or logged an error.
"""
import glob, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
LOGS = os.path.join(HERE, "logs")
ANSI = re.compile(r"\x1b\[[0-9;]*m")
ERROR = re.compile(r"\bERROR\b|uncaughtException|unhandledRejection|MODULE_NOT_FOUND|ECONNREFUSED|ENOTFOUND|\bFATAL\b|Exception:", re.I)
WARN = re.compile(r"\bWARN(ING)?\b")
IGNORE = [re.compile(p) for p in (
    r"SocketGateway subscribed to the",  # message names such as "error-in-wallet-creation-process"
    r"AWS SDK for JavaScript \(v2\)",  # deprecation banner; tracked separately (aws-sdk v3 migration)
)]
# agent-service auto-spins-up the platform-admin agent at boot; agent-provisioning does that by running `docker run`
# through the host Docker socket, which the smoke stack intentionally does not mount (it would start containers on the
# host). These errors are therefore expected here and reported as notes, not failures.
# Only the exact failure the smoke stack produces is exempt: provisioning exits 125 (docker run without a socket).
# Each exemption is a quota tied to the number of such failures (and, for RpcException, to their context ids), so
# an additional or unrelated provisioning/agent-service error in the same run is still reported as a real error.
PROVISION_125 = re.compile(r"\[walletProvision\] - error in wallet provision: Agent provisioning script failed \(exit code 125\)$")
CONTEXT_ID = re.compile(r"\(([0-9a-f-]{36})\)")
EXPECTED_PATTERNS = {
    "agent-service": [re.compile(r"\[natsCall\] - error in wallet provision : \{\}$"),
                      re.compile(r"\[_agentSpinup\] - Error in Agent spin up : \{\}$")],
    "agent-provisioning": [PROVISION_125,
                           re.compile(r"AnyExceptionFilter caught error: .*exit code 125")],
}
RPC_EXCEPTION = re.compile(r"Its RpcException$")
UP_MARKER = ": all dependencies reachable ("


def dependency_summary(line):
    """Text inside the parentheses of '<svc>: all dependencies reachable (...)', or None (string search, no regex)."""
    start = line.find(UP_MARKER)
    if start < 0:
        return None
    start += len(UP_MARKER)
    return line[start:line.find(")", start)]
STARTED = re.compile(r"successfully started|listening to NATS|is listening on port|Seed.*(complete|done)", re.I)


def clean(path):
    return [ANSI.sub("", l.rstrip()) for l in open(path, errors="replace")]


docker_path = os.path.join(LOGS, "agent-provisioning.log")
failures_125 = [l for l in (clean(docker_path) if os.path.exists(docker_path) else []) if PROVISION_125.search(l)]
failure_ids = {m.group(1) for m in (CONTEXT_ID.search(l) for l in failures_125) if m}


def split_expected(svc, errors):
    """Returns (expected, unexpected); every exemption is limited to one line per known exit-125 failure."""
    quota = {p: len(failures_125) for p in EXPECTED_PATTERNS.get(svc, [])}
    if svc == "agent-service":
        # agent-service lines carry no context id, so correlate by shape: every exit-125 failure produces exactly one
        # natsCall + one _agentSpinup line. A lone or surplus line means a different failure, so nothing is exempt.
        # Known limit: without a context id in these lines this is shape/count matching, not proof of the same request.
        counts = [sum(1 for line in errors if p.search(line)) for p in quota]
        if any(count != len(failures_125) for count in counts):
            quota = dict.fromkeys(quota, 0)
    quota[RPC_EXCEPTION] = len(failures_125) if svc == "agent-provisioning" else 0
    expected, unexpected = [], []
    for line in errors:
        matched = next((p for p in quota if p.search(line)), None)
        ctx = CONTEXT_ID.search(line)
        if matched is RPC_EXCEPTION and not (ctx and ctx.group(1) in failure_ids):
            matched = None
        if matched is not None and quota[matched] > 0:
            quota[matched] -= 1
            expected.append(line)
        else:
            unexpected.append(line)
    return expected, unexpected
rows, failed = [], False
for path in sorted(glob.glob(os.path.join(LOGS, "*.log"))):
    svc = os.path.basename(path)[:-4]
    lines = clean(path)
    state_file = os.path.join(LOGS, f"{svc}.state")
    state = open(state_file).read().strip() if os.path.exists(state_file) else "?"
    health_file = os.path.join(LOGS, f"{svc}.health")
    health = open(health_file).read().strip() if os.path.exists(health_file) else ""
    all_errors = [l for l in lines if ERROR.search(l) and not any(p.search(l) for p in IGNORE)]
    expected, errors = split_expected(svc, all_errors)
    warns = [l for l in lines if WARN.search(l) and not any(p.search(l) for p in IGNORE)]
    deps = next((s for s in map(dependency_summary, lines) if s is not None), None)
    started = any(STARTED.search(l) for l in lines)
    one_shot = svc == "seed"
    ok_state = state.startswith("exited exit=0") if one_shot else state.startswith("running")
    # api-gateway /platform/health requires a JWT, so 401 means "up and enforcing auth"
    ok_health = one_shot or health.startswith("200") or (svc == "api-gateway" and health.startswith("401"))
    ok = ok_state and ok_health and not errors and (one_shot or started)
    failed |= not ok
    rows.append((svc, ok, state, health.split(" ", 1)[0] or "-", deps or "-", started, errors, warns, expected))

print("# Smoke test report\n")
print("| Service | Result | Container | /health/ready | Dependencies (startup log) | Errors | Warnings |")
print("|---|---|---|---|---|---|---|")
for svc, ok, state, h, deps, started, errors, warns, expected in rows:
    print(f"| {svc} | {'PASS' if ok else 'FAIL'} | {state} | {h} | {deps} | {len(errors)} | {len(warns)} |")
print()
for svc, ok, state, h, deps, started, errors, warns, expected in rows:
    if errors or warns or expected or not ok:
        print(f"## {svc}")
        if not started and svc != "seed":
            print("- no startup/listening line found")
        for l in errors[:8]:
            print(f"- ERROR: `{l[:220]}`")
        for l in expected[:3]:
            print(f"- EXPECTED (no Docker socket in smoke stack): `{l[:200]}`")
        for l in warns[:5]:
            print(f"- WARN: `{l[:220]}`")
        print()
sys.exit(1 if failed else 0)
