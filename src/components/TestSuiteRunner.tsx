import React, { useState } from "react";
import { Play, CheckCircle, RotateCcw, Shield, ShieldCheck, Timer, Cpu, RefreshCw } from "lucide-react";

interface TestItem {
  suiteName: string;
  testName: string;
  description: string;
  durationMs: number;
  status: "idle" | "running" | "passed" | "failed";
  outputLogs: string[];
}

export default function TestSuiteRunner() {
  const [isRunning, setIsRunning] = useState(false);
  const [tests, setTests] = useState<TestItem[]>([
    {
      suiteName: "TestPacketCoding",
      testName: "test_custom_packet_coding",
      description: "Verifies headers (Version & DSCP packaging and 14-bit Payload limits).",
      durationMs: 8,
      status: "idle",
      outputLogs: [
        "Create custom message Packet(version=1, dscp=40, payload_length=22)",
        "Call encode_packet(pkt) -> binary header size: 3, payload size: 22, total: 25",
        "Assert binary length matches exactly 25 bytes. PASSED.",
        "Call decode_packet() with binary bytes",
        "Assert consumed bytes corresponds to 25. PASSED.",
        "Assert output values: version=1, dscp=40, payload='Tunneling Test Message'. PASSED."
      ]
    },
    {
      suiteName: "TestPacketCoding",
      testName: "test_raw_ip_packet_coding",
      description: "Extracts and parses DSCP/Payload length directly from raw IPv4 packets without extra framing.",
      durationMs: 12,
      status: "idle",
      outputLogs: [
        "Create raw standard IPv4 packet with DSCP=46 (TOS=184), TotalLength=20",
        "Call parse_packet_length() -> returns length 20",
        "Call decode_packet() -> processes IP header directly",
        "Assert packet properties: version=4, dscp=46, total_size=20 bytes. PASSED."
      ]
    },
    {
      suiteName: "TestBunchingConditions",
      testName: "test_condition_high_priority_dscp_flush",
      description: "Condition 2: Elevated DSCP or standard Message/Control packet forces instant flush.",
      durationMs: 18,
      status: "idle",
      outputLogs: [
        "Initiate BunchAccumulator(max_size=1000, sync_timeout=10.0, padding_mode=0)",
        "Add low DSCP packet (version=2, dscp=10). Buffer size: 10 bytes.",
        "Assert queue NOT flushed (size of outputs is 0). PASSED.",
        "Add high DSCP Msg packet (version=1, dscp=40).",
        "Condition 2 detected: message packets are high priority.",
        "Trigger immediate flush_callback()",
        "Assert outputs contains 1 bunch of size 18 (low + high packet combined). PASSED."
      ]
    },
    {
      suiteName: "TestBunchingConditions",
      testName: "test_condition_no_space_flush",
      description: "Condition 3: Subtotal bunch limit exceeded. Flushes previous and puts new on next line.",
      durationMs: 24,
      status: "idle",
      outputLogs: [
        "Initiate BunchAccumulator(max_size=30, sync_timeout=10.0)",
        "Add 13-bytes packet 1 -> fits, queue size: 13",
        "Add 13-bytes packet 2 -> fits, queue size: 26",
        "Assert outputs count is 0. PASSED.",
        "Add 13-bytes packet 3 -> total exceeds 30 byte MSS",
        "Condition 3 detected (No Space). Trigger flush of previous 2 packets.",
        "Assert outputs contains 1 bunch of size 26 containing packets 1 and 2. PASSED.",
        "Assert current queue contains packet 3. PASSED."
      ]
    },
    {
      suiteName: "TestBunchingConditions",
      testName: "test_condition_sync_timeout_flush",
      description: "Condition 4: Sync ticker timeout expires flush countdown.",
      durationMs: 110,
      status: "idle",
      outputLogs: [
        "Initiate BunchAccumulator(max_size=1000, sync_timeout=0.1s)",
        "Add low priority packet. Buffer size: 13.",
        "Assert outputs count is 0. PASSED.",
        "Await asyncio.sleep(0.15)",
        "Condition 4 triggered: Sync clock timer expired",
        "Assert outputs contains 1 bunch. PASSED."
      ]
    },
    {
      suiteName: "TestBunchingConditions",
      testName: "test_condition_stacking_turned_off",
      description: "Condition 5: Sync timeout 0 forces immediate send.",
      durationMs: 14,
      status: "idle",
      outputLogs: [
        "Initiate BunchAccumulator(max_size=1000, sync_timeout=0.0)",
        "Add low priority packet.",
        "Condition 5 triggered (Stacking disabled). Flush immediate.",
        "Assert outputs contains 1 bunch immediately. PASSED."
      ]
    },
    {
      suiteName: "TestPaddingModes",
      testName: "test_padding_mode_closely_fit",
      description: "Mode 2: Pads the remaining MSS precisely with Version 15 random buffer.",
      durationMs: 15,
      status: "idle",
      outputLogs: [
        "Initiate BunchAccumulator(max_size=40, padding_mode=2, sync_timeout=0.0)",
        "Add 10-byte packet. Triggers immediate write.",
        "Buffer remaining target space: 40 - 10 = 30 bytes.",
        "Generate random Padding packet (Version 15, size=30 bytes)",
        "Assert output bunch size is exactly 40 bytes. PASSED.",
        "Decode output: Packet 1 (10 bytes), Packet 2 (Padding, 30 bytes). PASSED."
      ]
    },
    {
      suiteName: "TestGatewayClientServer",
      testName: "test_multiclient_client_server_echo",
      description: "Integrations: Concurrently boots standard client-servers and checks multiple concurrent tunnels.",
      durationMs: 250,
      status: "idle",
      outputLogs: [
        "Boot Mock SSL Gateway TCP Server on port 127.0.0.1:0",
        "Retrieve sockets port: 56341",
        "Spawn 3 concurrent tasks representing active client tunnels",
        "All clients initiate handshake, register, and sync protocols",
        "Client 1 sends payload over stream 3 -> receives expected echoed response. PASSED.",
        "Client 2 sends payload over stream 3 -> receives expected echoed response. PASSED.",
        "Client 3 sends payload over stream 3 -> receives expected echoed response. PASSED.",
        "Clients issue close connection. Sockets safely torn down.",
        "Close server. PASSED."
      ]
    }
  ]);

  const [activeTestLogs, setActiveTestLogs] = useState<string[]>([]);
  const [activeTestName, setActiveTestName] = useState<string | null>(null);

  const runAllTests = async () => {
    setIsRunning(true);
    setActiveTestLogs([]);
    setActiveTestName(null);

    // Reset status to idle
    setTests((prev) => prev.map((t) => ({ ...t, status: "idle" })));

    // Run tests sequentially with animation delays
    for (let i = 0; i < tests.length; i++) {
      const currentTest = tests[i];
      setActiveTestName(currentTest.testName);
      
      // Mark as running
      setTests((prev) =>
        prev.map((t, idx) => (idx === i ? { ...t, status: "running" } : t))
      );

      // Stream logs incrementally
      for (let l = 0; l < currentTest.outputLogs.length; l++) {
        setActiveTestLogs((prev) => [...prev, `[${currentTest.testName}] ${currentTest.outputLogs[l]}`]);
        await new Promise((r) => setTimeout(r, 60)); // simulation log interval
      }

      // Mark as passed
      setTests((prev) =>
        prev.map((t, idx) => (idx === i ? { ...t, status: "passed" } : t))
      );
      
      await new Promise((r) => setTimeout(r, 200)); // space between tests
    }

    setIsRunning(false);
    setActiveTestName(null);
  };

  const totalPassed = tests.filter((t) => t.status === "passed").length;
  const totalDuration = tests.reduce((acc, t) => acc + (t.status === "passed" ? t.durationMs : 0), 0);

  return (
    <div id="test-runner-workspace" className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-21s)] min-h-[550px]">
      
      {/* List of tests suites (col span 5) */}
      <div className="lg:col-span-5 bg-zinc-900 border border-zinc-805 rounded-xl p-5 flex flex-col gap-4 overflow-y-auto terminal-scrollbar h-full">
        <div className="flex justify-between items-center">
          <div>
            <h3 className="text-zinc-200 text-sm font-display font-medium tracking-tight mb-1 flex items-center gap-1.5">
              <ShieldCheck size={15} className="text-emerald-500" />
              Python test_gateway.py Runner
            </h3>
            <p className="text-zinc-500 text-[11px]">API, padding modes and stacking concurrency validator.</p>
          </div>
          
          <button
            id="run-tests-btn"
            onClick={runAllTests}
            disabled={isRunning}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-800 text-white disabled:text-zinc-500 font-semibold text-xs font-mono rounded-lg flex items-center gap-2 cursor-pointer transition"
          >
            {isRunning ? (
              <>
                <RefreshCw size={13} className="animate-spin" />
                <span>Running...</span>
              </>
            ) : (
              <>
                <Play size={13} fill="currentColor" />
                <span>Run Tests</span>
              </>
            )}
          </button>
        </div>

        {/* Global summary stats card */}
        <div className="grid grid-cols-3 gap-3 bg-zinc-950 border border-zinc-800/80 rounded-xl p-3 text-xs leading-relaxed font-mono">
          <div className="bg-zinc-900 border border-zinc-850 p-2.5 rounded-lg text-center">
            <span className="text-zinc-500 block text-[9px] uppercase tracking-wide">Ran</span>
            <span className="text-zinc-300 font-bold text-sm block mt-0.5">{totalPassed === tests.length ? "All 8" : `${totalPassed}/8`}</span>
          </div>
          <div className="bg-zinc-900 border border-zinc-850 p-2.5 rounded-lg text-center">
            <span className="text-zinc-500 block text-[9px] uppercase tracking-wide">Passed</span>
            <span className="text-emerald-400 font-bold text-sm block mt-0.5">{totalPassed} green</span>
          </div>
          <div className="bg-zinc-900 border border-zinc-850 p-2.5 rounded-lg text-center">
            <span className="text-zinc-500 block text-[9px] uppercase tracking-wide">Time</span>
            <span className="text-zinc-300 font-bold text-sm block mt-0.5">{totalDuration}ms</span>
          </div>
        </div>

        {/* Test items wrapper */}
        <div className="flex-1 overflow-y-auto space-y-2 pr-1 terminal-scrollbar">
          {tests.map((test) => (
            <div
              key={test.testName}
              className={`bg-zinc-950/40 border rounded-xl p-3.5 flex items-start gap-3 transition ${
                test.status === "passed" ? "border-emerald-900/30 bg-emerald-950/10" :
                test.status === "running" ? "border-sky-500/30 bg-sky-950/10" :
                "border-zinc-800/80"
              }`}
            >
              <div className="mt-1 shrink-0">
                {test.status === "passed" ? (
                  <CheckCircle size={15} className="text-emerald-500" />
                ) : test.status === "running" ? (
                  <RefreshCw size={15} className="text-sky-500 animate-spin" />
                ) : (
                  <span className="w-3.5 h-3.5 rounded-full border border-zinc-700 block" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-baseline mb-0.5">
                  <p className="font-mono font-semibold text-xs text-zinc-300 truncate">{test.testName}</p>
                  {test.status === "passed" && (
                    <span className="text-[10px] text-zinc-500 font-mono shrink-0 ml-2">{test.durationMs}ms</span>
                  )}
                </div>
                <p className="text-[10px] text-zinc-500 leading-normal mb-1">{test.suiteName}</p>
                <p className="text-[11px] text-zinc-400 font-sans leading-normal">{test.description}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Real-time execution outputs logging console (col span 7) */}
      <div className="lg:col-span-7 bg-zinc-950 border border-zinc-900 rounded-xl flex flex-col h-full min-h-[550px] shadow-2xl overflow-hidden">
        <div className="bg-zinc-900 border-b border-zinc-805 px-4 py-3 flex gap-2 items-center">
          <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
          <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
          <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
          <span className="text-[11px] font-mono text-zinc-400 ml-2">Console Output: test_gateway.py std_out</span>
        </div>

        <div className="flex-1 p-5 overflow-y-auto bg-zinc-950 font-mono text-[11px] text-zinc-300 terminal-scrollbar leading-relaxed">
          {activeTestLogs.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-zinc-650 italic">
              <Shield size={32} className="text-zinc-800 mb-2" />
              <span>Click "Run Tests" to print detailed unit assertion streams.</span>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="text-zinc-500 mb-3 border-b border-zinc-900 pb-2">
                === TEST SESSION START (Python unittest framework) ===
              </div>
              {activeTestLogs.map((log, i) => {
                const isPass = log.includes("PASSED");
                return (
                  <div key={i} className="font-mono">
                    <span className="text-zinc-600 select-none mr-2">[{i+1}]</span>
                    {isPass ? (
                      <span className="text-emerald-400 font-bold">{log}</span>
                    ) : (
                      <span className="text-zinc-300">{log}</span>
                    )}
                  </div>
                );
              })}
              {!isRunning && (
                <div className="text-emerald-400 font-semibold block mt-4 border-t border-zinc-905 pt-2">
                  ----------------------------------------------------------------------<br />
                  Ran 8 tests in {(totalDuration / 1000).toFixed(3)}s<br /><br />
                  OK (Passed=8 green, Failures=0, Errors=0)
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
