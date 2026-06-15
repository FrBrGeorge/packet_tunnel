import React, { useState, useEffect, useRef } from "react";
import { 
  Play, StopCircle, HardDrive, Wifi, Send, Trash2, 
  Clock, AlertTriangle, Cpu, Layers, HelpCircle, ArrowRight
} from "lucide-react";

interface SimPacket {
  id: string;
  version: number;
  dscp: number;
  payload: string;
  size: number;
  isHighPriority: boolean;
}

interface LogLine {
  time: string;
  level: "INFO" | "DEBUG" | "SUCCESS" | "WARN";
  module: string;
  msg: string;
}

export default function PlayboardSimulator() {
  // Configs
  const [paddingMode, setPaddingMode] = useState<number>(2); // 0: None, 1: Random, 2: Closely fit
  const [syncTimeout, setSyncTimeout] = useState<number>(0.5); // 0.5s default
  const [selectedProtocol, setSelectedProtocol] = useState<string>("Echo");
  const [echoFilter, setEchoFilter] = useState<number>(0);
  const [maxBunchSize, setMaxBunchSize] = useState<number>(500); // Small MSS (500b) makes it easy to visualize overflows!
  const [clientDscp, setClientDscp] = useState<number>(10);

  // Connection State
  const [isServerRunning, setIsServerRunning] = useState<boolean>(true);
  const [isClientConnected, setIsClientConnected] = useState<boolean>(true);
  const [serverID, setServerID] = useState<string>("EchoServer-a9f31d");

  // Simulated Buffers
  const [bunchQueue, setBunchQueue] = useState<SimPacket[]>([]);
  const [activeTimerLeft, setActiveTimerLeft] = useState<number | null>(null);
  
  // Custom Packet Maker Input
  const [packetType, setPacketType] = useState<string>("Message"); // Message, IPv4, IPv6, Custom
  const [customVersion, setCustomVersion] = useState<number>(3);
  const [packetPayload, setPacketPayload] = useState<string>("Hello, Secure Tunnel World!");

  // Logs terminal
  const [logs, setLogs] = useState<LogLine[]>([
    { time: "09:58:01", level: "INFO", module: "server", msg: "Tunnel Server listening on local port 8443 (SSL set)" },
    { time: "09:58:02", level: "INFO", module: "client", msg: "Establishing socket connection to 127.0.0.1:8443 over SSL..." },
    { time: "09:58:02", level: "DEBUG", module: "client", msg: "Sending handshake request Control packet (Version 0)" },
    { time: "09:58:02", level: "DEBUG", module: "server", msg: "Received handshake request: PaddingMode=2, SyncTimeout=0.5, Protocol=Echo" },
    { time: "09:58:02", level: "DEBUG", module: "server", msg: "Sending handshaking response Control: PaddingMode=2, SyncTimeout=0.5, ServerID=EchoServer-a9f31d" },
    { time: "09:58:02", level: "SUCCESS", module: "client", msg: "Secure Handshake completed! Tunnel activated. 14 virtual stream channels bound." }
  ]);

  const terminalEndRef = useRef<HTMLDivElement | null>(null);
  const timerIntervalRef = useRef<any>(null);

  // Scroll terminal logs automatically
  useEffect(() => {
    if (terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs]);

  // Synchronous Timer countdown simulation
  useEffect(() => {
    if (activeTimerLeft !== null) {
      if (activeTimerLeft <= 0) {
        setActiveTimerLeft(null);
        flushBunch("timer_expiry");
      } else {
        const id = setTimeout(() => {
          setActiveTimerLeft(prev => prev !== null ? Math.max(0, Number((prev - 0.1).toFixed(1))) : null);
        }, 100);
        return () => clearTimeout(id);
      }
    }
  }, [activeTimerLeft]);

  // Add Log Line
  const addLog = (level: "INFO" | "DEBUG" | "SUCCESS" | "WARN", module: string, msg: string) => {
    const formatTime = () => {
      const now = new Date();
      return now.toTimeString().split(" ")[0];
    };
    setLogs((prev) => [...prev, { time: formatTime(), level, module, msg }]);
  };

  const startServer = () => {
    setIsServerRunning(true);
    addLog("INFO", "server", "Secure SSL Tunnel Server started on port 8443");
  };

  const stopServer = () => {
    setIsServerRunning(false);
    setIsClientConnected(false);
    setBunchQueue([]);
    setActiveTimerLeft(null);
    addLog("WARN", "server", "SSL Tunnel Server stopped. All connections dismantled.");
  };

  const connectClient = () => {
    if (!isServerRunning) {
      addLog("WARN", "client", "Cannot connect client: Server is offline");
      return;
    }
    setIsClientConnected(true);
    addLog("INFO", "client", "Connecting to SSL Gateway...");
    addLog("DEBUG", "client", `Handshake Negotiation: PaddingMode=${paddingMode}, StakingSyncTimeout=${syncTimeout}, RequestedProtocol=${selectedProtocol}`);
    addLog("DEBUG", "server", `Resolving handshaking. Applying configurations: PaddingMode=${paddingMode}, SyncTimeout=${syncTimeout}`);
    addLog("SUCCESS", "client", "Tunnel activated. Client registered and synchronized.");
  };

  const disconnectClient = () => {
    if (bunchQueue.length > 0) {
      // Condition 1: peer closes connection flushes remaining packets
      addLog("DEBUG", "client", "Condition 1 met: Client tearing down socket connection. Immediate flush of remaining accumulated buffer.");
      flushBunch("close");
    }
    setIsClientConnected(false);
    addLog("WARN", "client", "Client disconnected from Gateway (Condition 1 triggered).");
  };

  // Flush Bunch
  const flushBunch = (reason: string, customQueueForClose?: SimPacket[]) => {
    const activeQueue = customQueueForClose || bunchQueue;
    if (activeQueue.length === 0) return;

    let subtotalSize = activeQueue.reduce((acc, p) => acc + p.size, 0);
    const serializedPacketsCount = activeQueue.length;
    const remainingSpace = maxBunchSize - subtotalSize;

    let paddingAddedSize = 0;
    let finalSize = subtotalSize;
    let addPaddingPacket = false;

    if (remainingSpace >= 3) {
      if (paddingMode === 1) { // Random size padding
        paddingAddedSize = Math.floor(Math.random() * (remainingSpace - 3 + 1)) + 3;
        finalSize += paddingAddedSize;
        addPaddingPacket = true;
      } else if (paddingMode === 2) { // Closely fit padding
        paddingAddedSize = remainingSpace;
        finalSize = maxBunchSize;
        addPaddingPacket = true;
      }
    }

    addLog("INFO", "client", `[Flushing Bunch] Triggered by: ${reason.replace("_", " ").toUpperCase()}`);
    addLog(
      "DEBUG", 
      "client", 
      `Sending raw bunch over TLS Socket: BasePayloadSize=${subtotalSize}B, PacketCount=${serializedPacketsCount}, PaddingUsed=${paddingAddedSize}B, TotalBunchOnWire=${finalSize}B`
    );

    // Simulate Server Receiving
    setTimeout(() => {
      if (!isServerRunning) return;
      addLog("DEBUG", "server", `Incoming Bunch: BytesRead=${finalSize}B. Initiating framing extraction...`);
      
      // Decapsulate packets
      activeQueue.forEach((pkt) => {
        addLog("DEBUG", "server", `Extracted Packet: Version=${pkt.version}, DSCP=${pkt.dscp}, PayloadLength=${pkt.size - (pkt.version === 4 ? 20 : pkt.version === 6 ? 40 : 3)}B`);
      });

      if (addPaddingPacket) {
        addLog("DEBUG", "server", `Extracted Packet: Version=15 (Padding), Size=${paddingAddedSize}B. Dropping immediately.`);
      }

      // Process in protocol
      if (selectedProtocol === "Devnull") {
        activeQueue.forEach((pkt) => {
          addLog("DEBUG", "server", `[Devnull] Silently dropping incoming Packet of Version ${pkt.version}`);
        });
      } else if (selectedProtocol === "Log") {
        activeQueue.forEach((pkt) => {
          addLog("DEBUG", "server", `[Log] Metadata: Version=${pkt.version}, DSCP=${pkt.dscp}, Size=${pkt.size}B`);
          if (pkt.version === 1) {
            addLog("INFO", "server", `[Log] [INFO] Message payload content: '${pkt.payload}'`);
          }
        });
      } else if (selectedProtocol === "Echo") {
        activeQueue.forEach((pkt) => {
          addLog("DEBUG", "server", `[${serverID}] Metadata: Version=${pkt.version}, DSCP=${pkt.dscp}, Size=${pkt.size}B`);
          if (pkt.version === 1) {
            addLog("INFO", "server", `[${serverID}] [INFO] Message payload content: '${pkt.payload}'`);
          }

          // Echo check
          const isFilterMatch = echoFilter === 0 || pkt.version === echoFilter;
          if (isFilterMatch && pkt.version !== 0 && pkt.version !== 15) {
            addLog("DEBUG", "server", `[${serverID}] Echoing back packet Version ${pkt.version} (DSCP ${pkt.dscp}) ...`);
            // Show echo on client terminal
            setTimeout(() => {
              addLog("INFO", "client", `[Echo Response] Received back packet on stream pair [Version ${pkt.version}], Payload: '${pkt.payload}'`);
            }, 100);
          }
        });
      }
    }, 250);

    setBunchQueue([]);
    setActiveTimerLeft(null);
  };

  // Send packet to the bunch accumulator
  const handleSendPacket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isClientConnected) {
      addLog("WARN", "client", "Cannot send: Client is disconnected from Tunnel Gateway.");
      return;
    }

    // Determine values
    let version = 1; // Message default
    let isHighPriority = false;

    if (packetType === "Message") {
      version = 1;
      isHighPriority = true; // Control and Message are always high priority dscp
    } else if (packetType === "IPv4") {
      version = 4;
      isHighPriority = clientDscp >= 32;
    } else if (packetType === "IPv6") {
      version = 6;
      isHighPriority = clientDscp >= 32;
    } else if (packetType === "Custom") {
      version = customVersion;
      isHighPriority = clientDscp >= 32;
    }

    // Calculate bytes size: Header + Payload
    let payloadBytes = packetPayload.length;
    let totalPacketSize = 0;
    if (version === 4) {
      totalPacketSize = 20 + payloadBytes; // IPv4 standard header
    } else if (version === 6) {
      totalPacketSize = 40 + payloadBytes; // IPv6 standard header
    } else {
      totalPacketSize = 3 + payloadBytes; // Custom Packet header
    }

    const newPacket: SimPacket = {
      id: Math.random().toString(36).substring(2, 7),
      version,
      dscp: isHighPriority && version === 1 ? 40 : clientDscp, // message has high priority
      payload: packetPayload,
      size: totalPacketSize,
      isHighPriority
    };

    // Evaluate subtotal sizes
    const currentSubtotal = bunchQueue.reduce((acc, p) => acc + p.size, 0);

    // Condition 3 Check: No space in the bunch to accumulate next package
    if (currentSubtotal + totalPacketSize > maxBunchSize) {
      addLog("DEBUG", "client", `Condition 3 met: Current subtotal ${currentSubtotal}B + next packet ${totalPacketSize}B exceeds MSS ${maxBunchSize}B. Flushing CURRENT bunch first.`);
      
      // Flush original bunch
      const cachedQueue = [...bunchQueue];
      flushBunch("no_space", cachedQueue);
      
      // Place the current packet in a fresh bunch
      setBunchQueue([newPacket]);
      addLog("DEBUG", "client", `Buffered Packet [id: ${newPacket.id}] into a new fresh bunch.`);
      
      // Start countdown of timer for the new bunch
      if (syncTimeout > 0) {
        setActiveTimerLeft(syncTimeout);
      } else {
        // Stacking turned off
        addLog("DEBUG", "client", "Condition 5 met: Stacking off (sync timeout 0) flushing immediately.");
        flushBunch("stacking_off", [newPacket]);
        setBunchQueue([]);
      }
    } else {
      // Accumulate
      const updatedQueue = [...bunchQueue, newPacket];
      setBunchQueue(updatedQueue);
      addLog("DEBUG", "client", `Buffered Packet [id: ${newPacket.id}] into queue. Subtotal size: ${currentSubtotal + totalPacketSize}B`);

      // Condition 5 check: Stacking turned off (timeout 0)
      if (syncTimeout === 0) {
        addLog("DEBUG", "client", "Condition 5 met: Stacking is disabled (sync timeout is 0). Immediate flush of bunch.");
        flushBunch("stacking_off", updatedQueue);
      }
      // Condition 2 Check: DSCP flag / Control/Message demands immediate sending
      else if (newPacket.isHighPriority) {
        addLog(
          "DEBUG", 
          "client", 
          `Condition 2 met: Packet Version=${newPacket.version} holds high DSCP priority / type (DSCP ${newPacket.dscp}). Triggering immediate flush.`
        );
        flushBunch("high_priority", updatedQueue);
      }
      // Condition 4 check: Sync Timeout active
      else if (syncTimeout > 0) {
        // Initialize timer countdown if it's the first packet in the bunch
        if (bunchQueue.length === 0) {
          addLog("DEBUG", "client", `Condition 4 countdown initialized: Starting sync timeout clock of ${syncTimeout}s.`);
          setActiveTimerLeft(syncTimeout);
        }
      }
    }
  };

  const clearTerm = () => {
    setLogs([]);
  };

  // Percentage fill calculation
  const totalBSize = bunchQueue.reduce((acc, p) => acc + p.size, 0);
  const percentFill = Math.min(100, Math.round((totalBSize / maxBunchSize) * 100));

  return (
    <div id="playboard-sandbox" className="grid grid-cols-1 xl:grid-cols-12 gap-6 h-[calc(100vh-210px)] min-h-[580px]">
      
      {/* 1. Left controls panel (col span 4) */}
      <div className="xl:col-span-4 bg-zinc-900 border border-zinc-805 rounded-xl p-5 flex flex-col gap-5 overflow-y-auto terminal-scrollbar h-full">
        <div>
          <h3 className="text-zinc-200 text-sm font-display font-medium tracking-tight mb-1 flex items-center gap-1.5">
            <Layers size={14} className="text-emerald-500" />
            Gateway Parameters
          </h3>
          <p className="text-zinc-500 text-[11px]">Construct and tweak SSL tunnel stacking thresholds.</p>
        </div>

        {/* Connection switches bar */}
        <div className="bg-zinc-950 border border-zinc-800/80 rounded-xl p-3 flex gap-3 items-center">
          <div className="flex-1">
            <div className="flex items-center gap-1.5 mb-1">
              <span className={`w-2 h-2 rounded-full ${isServerRunning ? "bg-emerald-500" : "bg-red-500"}`} />
              <span className="text-[11px] text-zinc-300 font-mono">Server SSL</span>
            </div>
            <button
              id="server-toggle-btn"
              onClick={isServerRunning ? stopServer : startServer}
              className={`w-full py-1 px-2.5 text-[10px] font-mono font-medium rounded border transition ${
                isServerRunning 
                  ? "bg-red-950/20 text-red-400 border-red-900/50 hover:bg-red-950/40" 
                  : "bg-emerald-950/20 text-emerald-400 border-emerald-900/50 hover:bg-emerald-950/40"
              }`}
            >
              {isServerRunning ? "Shutdown SSL Server" : "Boot SSL Server"}
            </button>
          </div>

          <div className="border-l border-zinc-900 h-8 mt-1" />

          <div className="flex-1">
            <div className="flex items-center gap-1.5 mb-1">
              <span className={`w-2 h-2 rounded-full ${isClientConnected ? "bg-emerald-500" : "bg-zinc-600"}`} />
              <span className="text-[11px] text-zinc-300 font-mono">Client Node</span>
            </div>
            <button
              id="client-toggle-btn"
              onClick={isClientConnected ? disconnectClient : connectClient}
              disabled={!isServerRunning}
              className={`w-full py-1 px-2.5 text-[10px] font-mono font-medium rounded border transition disabled:opacity-50 ${
                isClientConnected 
                  ? "bg-zinc-800 text-zinc-300 border-zinc-700 hover:bg-zinc-700" 
                  : "bg-emerald-950/20 text-emerald-400 border-emerald-900/50 hover:bg-emerald-950/40"
              }`}
            >
              {isClientConnected ? "Disconnect Cleanly" : "Connect Client"}
            </button>
          </div>
        </div>

        {/* Inputs */}
        <div className="space-y-4 text-xs font-mono">
          <div>
            <label className="text-zinc-400 text-[11px] block mb-1.5">Max Bunch size limit (TCP Segment / MSS)</label>
            <select
              id="mss-select"
              value={maxBunchSize}
              onChange={(e) => {
                setMaxBunchSize(Number(e.target.value));
                setBunchQueue([]);
              }}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-zinc-300 focus:outline-none focus:border-emerald-500 text-xs"
            >
              <option value="150">150 Bytes (Aggressive Overflow Demo)</option>
              <option value="350">350 Bytes (Medium size segment)</option>
              <option value="500">500 Bytes (Recommended demo)</option>
              <option value="1460">1460 bytes (Standard Internet MSS)</option>
            </select>
          </div>

          <div>
            <label className="text-zinc-400 text-[11px] block mb-1.5">Stacking Sync Timeout seconds (0 = Stacking Off)</label>
            <div className="flex items-center gap-2">
              <input
                id="sync-timeout-range"
                type="range"
                min="0"
                max="3"
                step="0.1"
                value={syncTimeout}
                onChange={(e) => {
                  setSyncTimeout(Number(e.target.value));
                  setActiveTimerLeft(null);
                }}
                className="flex-1 accent-emerald-500"
              />
              <span className="text-zinc-300 text-xs font-mono w-12 text-right">{syncTimeout === 0 ? "Off (0s)" : `${syncTimeout}s`}</span>
            </div>
          </div>

          <div>
            <label className="text-zinc-400 text-[11px] block mb-1.5">Padding Obfuscative Mode</label>
            <div className="grid grid-cols-3 gap-1 px-0.5">
              {[
                { label: "M-0: None", val: 0 },
                { label: "M-1: Random", val: 1 },
                { label: "M-2: Close Fit", val: 2 }
              ].map((m) => (
                <button
                  id={`pad-mode-${m.val}`}
                  key={m.val}
                  type="button"
                  onClick={() => setPaddingMode(m.val)}
                  className={`py-2 text-[10px] rounded border transition font-mono ${
                    paddingMode === m.val
                      ? "bg-emerald-950/40 border-emerald-500 text-emerald-400"
                      : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:bg-zinc-900"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-zinc-800/60 my-4" />

          <div>
            <label className="text-zinc-400 text-[11px] block mb-1.5">Active Server Protocol</label>
            <select
              id="active-protocol-select"
              value={selectedProtocol}
              onChange={(e) => setSelectedProtocol(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-zinc-300 focus:outline-none focus:border-emerald-500 text-xs"
            >
              <option value="Devnull">Devnull (Drop all streams)</option>
              <option value="Log">Log (Log debug and message info)</option>
              <option value="Echo">Echo (Reply matching types)</option>
            </select>
          </div>

          {selectedProtocol === "Echo" && (
            <div>
              <label className="text-zinc-400 text-[11px] block mb-1.5">Echo filters (0 = Echo all streams)</label>
              <select
                id="echo-filter-select"
                value={echoFilter}
                onChange={(e) => setEchoFilter(Number(e.target.value))}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-zinc-300 focus:outline-none focus:border-emerald-500 text-xs"
              >
                <option value="0">0: Echo All Streams (Except 0/15)</option>
                <option value="1">1: Only Messages (Version 1)</option>
                <option value="4">4: Only IPv4 (Version 4)</option>
                <option value="6">6: Only IPv6 (Version 6)</option>
                <option value="3">3: Custom channel 3</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {/* 2. Right Interactive visualizers and output terminals (col span 8) */}
      <div className="xl:col-span-8 flex flex-col gap-6 h-full min-h-[580px]">
        {/* Dynamic queuing visual box */}
        <div className="bg-zinc-900 border border-zinc-805 rounded-xl p-5 shadow-lg flex flex-col gap-4 shrink-0">
          <div className="flex justify-between items-start">
            <div>
              <h4 className="font-display font-medium text-xs text-zinc-300 tracking-tight flex items-center gap-1.5">
                <Layers size={14} className="text-emerald-500" />
                Memory Bunch Accumulator Queue
              </h4>
              <p className="text-[10px] text-zinc-500">
                Visualizing Condition 2 (DSCP), Condition 3 (Space), and Condition 4 (Timeout timer).
              </p>
            </div>
            
            {/* Timers metadata */}
            <div className="flex gap-4 items-center">
              {activeTimerLeft !== null && (
                <div className="flex items-center gap-1.5 bg-amber-950/20 border border-amber-900/30 px-2.5 py-1 rounded text-[11px] font-mono text-amber-500">
                  <Clock size={12} className="shrink-0" />
                  <span>Sync clock: <strong className="font-bold">{activeTimerLeft}s</strong> antes</span>
                </div>
              )}
              <div className="text-[11px] font-mono text-zinc-400 text-right bg-zinc-950 border border-zinc-800 px-3 py-1 rounded">
                Accumulated size: <strong className="text-emerald-400">{totalBSize}B</strong> / <span className="text-zinc-500">{maxBunchSize}B</span>
              </div>
            </div>
          </div>

          {/* Graphical Queue segment chart */}
          <div className="w-full h-8 bg-zinc-950 border border-zinc-800 rounded-lg overflow-hidden flex relative items-center">
            {/* Segments progress wrapper */}
            {bunchQueue.map((pkt) => {
              const pktPercent = (pkt.size / maxBunchSize) * 100;
              return (
                <div
                  key={pkt.id}
                  style={{ width: `${pktPercent}%` }}
                  className={`h-full border-r border-zinc-950 text-[10px] font-mono flex flex-col items-center justify-center relative group select-none transition ${
                    pkt.version === 1 ? "bg-emerald-600 hover:bg-emerald-500 text-white" :
                    pkt.version === 4 ? "bg-blue-600 hover:bg-blue-500 text-white" :
                    pkt.version === 6 ? "bg-indigo-600 hover:bg-indigo-500 text-white" :
                    "bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                  }`}
                >
                  <span className="font-bold">{pkt.payload ? `v-${pkt.version}` : "?"}</span>
                  <div className="absolute hidden group-hover:block bottom-10 left-1/2 -translate-x-1/2 bg-zinc-950 border border-zinc-800 rounded p-2 text-[10px] z-50 shadow-2xl min-w-[120px] text-zinc-300 leading-normal pointer-events-none">
                    <p className="font-bold text-emerald-400">Packet #{pkt.id}</p>
                    <p>Version: {pkt.version}</p>
                    <p>DSCP: {pkt.dscp} {pkt.isHighPriority ? "(HIGH)" : ""}</p>
                    <p>Total Size: {pkt.size} bytes</p>
                    {pkt.payload && <p className="truncate">Payload: {pkt.payload}</p>}
                  </div>
                </div>
              );
            })}

            {/* Empty space filler */}
            {bunchQueue.length === 0 && (
              <span className="text-zinc-650 text-xs italic font-mono mx-auto pointer-events-none select-none">
                Bunch buffer is currently empty — waiting for write() calls...
              </span>
            )}
          </div>

          {/* Stacking / Padding interactive previewer */}
          {paddingMode > 0 && totalBSize > 0 && (
            <div className="bg-zinc-950 border border-zinc-800/60 rounded-xl p-3 flex justify-between items-center text-[11px] font-mono leading-relaxed">
              <div className="flex gap-2 items-center text-zinc-400">
                <Cpu size={14} className="text-emerald-500" />
                <span>Padding target remaining: <strong className="text-emerald-400">{maxBunchSize - totalBSize}B</strong></span>
              </div>
              <div className="text-zinc-500">
                {paddingMode === 1 ? (
                  <span>Will generate <span className="text-emerald-500">Random Size</span> padding packet on bunch flush.</span>
                ) : (
                  <span>Will generate a <span className="text-emerald-500">Closely Fit {maxBunchSize - totalBSize}B</span> padding packet on bunch flush.</span>
                )}
              </div>
            </div>
          )}

          {/* Packet Builder Forms */}
          <form onSubmit={handleSendPacket} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end bg-zinc-950 border border-zinc-800/80 rounded-xl p-3.5">
            <div className="md:col-span-3">
              <label className="text-[10px] text-zinc-500 font-mono block mb-1">Packet Type (Version)</label>
              <select
                id="packet-type-select"
                value={packetType}
                onChange={(e) => setPacketType(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-zinc-300 focus:outline-none focus:border-emerald-500 text-xs font-mono"
              >
                <option value="Message">Message (v-1, high DSCP)</option>
                <option value="IPv4">Raw IPv4 (v-4)</option>
                <option value="IPv6">Raw IPv6 (v-6)</option>
                <option value="Custom">Custom packets (v-3, etc)</option>
              </select>
            </div>

            {packetType === "Custom" && (
              <div className="md:col-span-1.5 shrink-0">
                <label className="text-[10px] text-zinc-500 font-mono block mb-1">Ver (2..14)</label>
                <input
                  id="custom-version-input"
                  type="number"
                  min="2"
                  max="14"
                  value={customVersion}
                  onChange={(e) => setCustomVersion(Number(e.target.value))}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-zinc-300 font-mono text-center text-xs"
                />
              </div>
            )}

            <div className={packetType === "Custom" ? "md:col-span-1.5" : "md:col-span-3"}>
              <label className="text-[10px] text-zinc-500 font-mono block mb-1">DSCP (0..63)</label>
              <select
                id="dscp-select"
                value={clientDscp}
                disabled={packetType === "Message"}
                onChange={(e) => setClientDscp(Number(e.target.value))}
                className="w-full bg-zinc-900 border border-zinc-800 p-2 text-zinc-300 rounded-lg focus:outline-none focus:border-emerald-500 text-xs font-mono disabled:opacity-50"
              >
                <option value="10">10: Default CS1</option>
                <option value="18">18: AF21 (Low)</option>
                <option value="26">26: AF31 (Medium)</option>
                <option value="32">32: CS4 (HIGH priority)</option>
                <option value="40">40: CS5 (HIGH priority)</option>
                <option value="46">46: EF (Immediate Flush)</option>
                <option value="56">56: CS7 (Immediate Flush)</option>
              </select>
            </div>

            <div className="md:col-span-4 flex-1">
              <label className="text-[10px] text-zinc-500 font-mono block mb-1">Payload string data</label>
              <input
                id="packet-payload-input"
                type="text"
                placeholder="Message or raw data content..."
                value={packetPayload}
                onChange={(e) => setPacketPayload(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-zinc-300 focus:outline-none focus:border-emerald-500 text-xs font-mono"
              />
            </div>

            <div className="md:col-span-2">
              <button
                id="inject-packet-btn"
                type="submit"
                disabled={!isClientConnected}
                className="w-full bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 font-semibold py-2.5 px-3 rounded-lg flex items-center justify-center gap-1.5 text-white shadow-md cursor-pointer transition disabled:opacity-50 text-xs font-mono"
              >
                <Send size={12} />
                <span>write()</span>
              </button>
            </div>
          </form>
        </div>

        {/* Live Logs Terminal console */}
        <div className="bg-zinc-950 border border-zinc-900 flex-1 rounded-xl shadow-2xl flex flex-col overflow-hidden">
          <div className="bg-zinc-900 border-b border-zinc-805 px-4 py-3 flex justify-between items-center">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-yellow-500/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
              <span className="text-[11px] font-mono text-zinc-400 font-medium ml-2">Gateway Socket Terminal Output</span>
            </div>
            
            <div className="flex gap-2">
              {bunchQueue.length > 0 && (
                <button
                  id="manual-flush-btn"
                  onClick={() => flushBunch("force_flush")}
                  className="flex items-center gap-1 px-2.5 py-1 bg-amber-950/30 hover:bg-amber-950/60 border border-amber-900/50 text-amber-400 rounded text-[10px] transition"
                >
                  <ArrowRight size={10} />
                  <span>Manual Flush()</span>
                </button>
              )}
              <button
                id="clear-logs-btn"
                onClick={clearTerm}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-800/80 hover:bg-zinc-800 hover:text-white border border-zinc-700 text-zinc-300 rounded text-[10px] transition"
              >
                <Trash2 size={10} />
                <span>Clear Terminal</span>
              </button>
            </div>
          </div>

          <div className="flex-1 p-5 overflow-y-auto font-mono text-[11px] space-y-2.5 select-text terminal-scrollbar">
            {logs.map((log, i) => {
              const levelColors = {
                INFO: "text-zinc-400",
                DEBUG: "text-blue-400",
                SUCCESS: "text-emerald-400",
                WARN: "text-amber-500"
              };
              const labelColors = {
                client: "bg-blue-950/40 text-blue-400 border border-blue-900/40",
                server: "bg-indigo-950/40 text-indigo-400 border border-indigo-900/40"
              };

              const mod = log.module === "client" ? "CLIENT" : "SERVER";

              return (
                <div key={i} className="flex gap-2.5 items-start font-mono leading-normal">
                  <span className="text-zinc-600 shrink-0 select-none">{log.time}</span>
                  <span className={`px-2 py-0.5 rounded text-[9px] font-semibold shrink-0 select-none ${
                    log.module === "client" ? labelColors.client : labelColors.server
                  }`}>
                    {mod}
                  </span>
                  <div className="flex-1">
                    <span className={`font-semibold shrink-0 ${levelColors[log.level]}`}>
                      {`[${log.level}] `}
                    </span>
                    <span className="text-zinc-200">{log.msg}</span>
                  </div>
                </div>
              );
            })}
            <div ref={terminalEndRef} />
          </div>
        </div>
      </div>
    </div>
  );
}
