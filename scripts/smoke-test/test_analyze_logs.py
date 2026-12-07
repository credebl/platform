#!/usr/bin/env python3
"""Checks the expected-error exemptions of analyze-logs.py: run with `python3 test_analyze_logs.py`."""
import os, shutil, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
CTX = "841ecc65-bbbd-47a2-b040-4540cb9ef50c"
PREFIX = "[credebl.platform.api] - undefined"
FAILURE_125 = f"{PREFIX} ({CTX}) ERROR [] [walletProvision] - error in wallet provision: Agent provisioning script failed (exit code 125)"
RPC = f"{PREFIX} ({CTX}) ERROR [,CommonService] Its RpcException"
SPINUP = [f"{PREFIX}  ERROR [,AgentServiceService] [natsCall] - error in wallet provision : {{}}",
          f"{PREFIX}  ERROR [,AgentServiceService] [_agentSpinup] - Error in Agent spin up : {{}}"]
STARTED = f"{PREFIX}  INFO [NestMicroservice] Nest microservice successfully started"


def run(provisioning, agent_service):
    work = tempfile.mkdtemp()
    try:
        shutil.copy(os.path.join(HERE, "analyze-logs.py"), work)
        os.makedirs(os.path.join(work, "logs"))
        for svc, lines in (("agent-provisioning", provisioning), ("agent-service", agent_service)):
            open(os.path.join(work, "logs", f"{svc}.log"), "w").write("\n".join([STARTED] + lines) + "\n")
            open(os.path.join(work, "logs", f"{svc}.state"), "w").write("running exit=0")
            open(os.path.join(work, "logs", f"{svc}.health"), "w").write("200 {}")
        out = subprocess.run([sys.executable, os.path.join(work, "analyze-logs.py")], capture_output=True, text=True)
        return out.returncode, out.stdout
    finally:
        shutil.rmtree(work)


class ExpectedErrors(unittest.TestCase):
    def test_known_exit_125_failure_passes(self):
        self.assertEqual(run([FAILURE_125, RPC], SPINUP)[0], 0)

    def test_same_messages_without_exit_125_fail(self):
        self.assertEqual(run([], SPINUP)[0], 1)

    def test_extra_agent_service_failure_alongside_exit_125_fails(self):
        self.assertEqual(run([FAILURE_125, RPC], SPINUP + [SPINUP[0]])[0], 1)

    def test_unrelated_rpc_exception_alongside_exit_125_fails(self):
        other = RPC.replace(CTX, "11111111-2222-3333-4444-555555555555")
        self.assertEqual(run([FAILURE_125, RPC, other], SPINUP)[0], 1)

    def test_unpaired_agent_service_error_alongside_exit_125_fails(self):
        self.assertEqual(run([FAILURE_125, RPC], [SPINUP[1]])[0], 1)

    def test_other_provisioning_error_fails(self):
        self.assertEqual(run([FAILURE_125, f"{PREFIX}  ERROR [] boom"], SPINUP)[0], 1)


if __name__ == "__main__":
    unittest.main()
