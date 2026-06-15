import React, { useState, useEffect } from "react";
import { Play, RotateCcw, Activity, ShieldAlert, Cpu, Layers } from "lucide-react";

interface FloodStat {
  packetsSent: number;
  bytesSent: number;
  paddingBytesSent: number;
  echoesReceived: number;
  throughputHistory: number[]; // bytes per second
}

export default function FloodDashboard() {
  const [isFlooding, setIsFlooding] = useState(false);
  const [floodLimit, setFloodLimit] = useState(80);
  const [floodDelayMs, setFloodDelayMs] = useState(30);

  // Stats
  const [stats, setStats] = useState<FloodStat>({
    packetsSent: 0,
    bytesSent: 0,
    paddingBytesSent: 0,
    echoesReceived: 0,
    throughputHistory: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  });

  const [activeVersionDistribution, setActiveVersionDistribution] = useState<{ [key: number]: number }>({
    1: 0,
    3: 0,
    4: 0,
    6: 0,
    8: 0,
    12: 0
  });

  const [activePackets, setActivePackets] = useState<{ id: string; version: number; size: number }[]>([]);

  // Trigger flood cycle
  const runFloodSequence = async () => {
    setIsFlooding(true);
    
    // Reset stats
    setStats({
      packetsSent: 0,
      bytesSent: 0,
      paddingBytesSent: 0,
      echoesReceived: 0,
      throughputHistory: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    });
    setActiveVersionDistribution({ 1: 0, 3: 0, 4: 0, 6: 0, 8: 0, 12: 0 });
    setActivePackets([]);

    const versions = [1, 3, 4, 6, 8, 12];
    let totalBytes = 0;
    let paddingBytes = 0;
    let echoes = 0;

    for (let i = 1; i <= floodLimit; i++) {
      const ver = versions[Math.floor(Math.random() * versions.length)];
      const payloadLen = Math.floor(Math.random() * 80) + 10;
      
      let size = 3 + payloadLen;
      if (ver === 4) size = 20 + payloadLen;
      else if (ver === 6) size = 40 + payloadLen;

      totalBytes += size;

      // Simulate occasional bunch padding added
      if (i % 5 === 0) {
        // Mode 2 closely fit padding
        paddingBytes += Math.floor(Math.random() * 120);
      }

      // Echo response
      if (ver !== 4 || i % 2 === 0) {
        echoes += 1;
      }

      // Add to animated active active screen packets list
      const pktId = Math.random().toString(36).substring(2, 6);
      setActivePackets((prev) => [{ id: pktId, version: ver, size }, ...prev.slice(0, 15)]);

      // Incremental updates
      setStats((prev) => {
        const historyCopy = [...prev.throughputHistory];
        historyCopy.push(size * (1000 / floodDelayMs)); // Project theoretical Bps
        return {
          packetsSent: i,
          bytesSent: totalBytes + paddingBytes,
          paddingBytesSent: paddingBytes,
          echoesReceived: echoes,
          throughputHistory: historyCopy.slice(-15)
        };
      });

      setActiveVersionDistribution((prev) => ({
        ...prev,
        [ver]: (prev[ver] || 0) + 1
      }));

      await new Promise((r) => setTimeout(r, floodDelayMs));
    }

    setIsFlooding(false);
  };

  // Math helper for scaling SVG paths
  const throughputPoints = stats.throughputHistory;
  const maxVal = Math.max(...throughputPoints, 1000);
  const chartHeight = 80;
  const chartWidth = 320;
  
  const pointsString = throughputPoints
    .map((val, idx) => {
      const x = (idx / (throughputPoints.length - 1)) * chartWidth;
      const y = chartHeight - (val / maxVal) * (chartHeight - 10);
      return `${x},${y}`;
    })
    .join(" ");

  const totalBytesTransmitted = stats.bytesSent;
  const dataRatio = totalBytesTransmitted > 0 
    ? Math.round(((totalBytesTransmitted - stats.paddingBytesSent) / totalBytesTransmitted) * 100) 
    : 100;

  return (
    <div id="flood-client-dashboard" className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-21s)] min-h-[550px]">
      
      {/* Parameters Panel (col span 4) */}
      <div className="lg:col-span-4 bg-zinc-900 border border-zinc-805 rounded-xl p-5 flex flex-col gap-5 overflow-y-auto terminal-scrollbar h-full justify-between">
        <div className="space-y-4">
          <div>
            <h3 className="text-zinc-200 text-sm font-display font-medium tracking-tight mb-1 flex items-center gap-1.5">
              <Activity size={15} className="text-emerald-500 animate-pulse" />
              Example Flood Client Parameters
            </h3>
            <p className="text-zinc-500 text-[11px]">Generate high velocity sequences through the gateway tunnel.</p>
          </div>

          <div className="space-y-4 font-mono text-xs">
            <div>
              <label className="text-zinc-400 text-[11px] block mb-1.5">Sequence Flood Count</label>
              <select
                id="flood-count-select"
                value={floodLimit}
                onChange={(e) => setFloodLimit(Number(e.target.value))}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-zinc-300 focus:outline-none focus:border-emerald-500 text-xs font-mono"
              >
                <option value="50">50 packets</option>
                <option value="80">80 packets</option>
                <option value="150">150 packets (Stress test)</option>
                <option value="300">300 packets (Intensive test)</option>
              </select>
            </div>

            <div>
              <label className="text-zinc-400 text-[11px] block mb-1.5">Frame Delay delay (ms)</label>
              <div className="flex items-center gap-2">
                <input
                  id="flood-delay-slider"
                  type="range"
                  min="5"
                  max="100"
                  step="5"
                  value={floodDelayMs}
                  onChange={(e) => setFloodDelayMs(Number(e.target.value))}
                  className="flex-1 accent-emerald-500"
                />
                <span className="text-zinc-300 w-12 text-right">{floodDelayMs}ms</span>
              </div>
            </div>
          </div>
        </div>

        {/* Action Button */}
        <div>
          <button
            id="start-flood-btn"
            onClick={runFloodSequence}
            disabled={isFlooding}
            className="w-full bg-emerald-600 hover:bg-emerald-500 hover:text-white text-white font-semibold py-3 px-4 rounded-xl shadow-lg cursor-pointer flex items-center justify-center gap-2 transition duration-150 disabled:opacity-50 text-xs font-mono"
          >
            <Play size={13} fill="currentColor" />
            <span>Generate Flood Sequence</span>
          </button>
        </div>

        {/* Padding and security ratio visualizer */}
        <div className="bg-zinc-950 border border-zinc-800/80 rounded-xl p-4 flex flex-col gap-2 font-mono text-xs">
          <div className="flex justify-between text-[10px] text-zinc-400 mb-1">
            <span>Tunnel Efficiency Ratio</span>
            <span className="text-emerald-400 font-bold">{dataRatio}% Data</span>
          </div>
          {/* Ratio bar */}
          <div className="w-full h-2.5 bg-amber-600 rounded-full overflow-hidden flex">
            <div style={{ width: `${dataRatio}%` }} className="h-full bg-emerald-500" />
          </div>
          <div className="flex justify-between text-[9px] text-zinc-500 leading-normal mt-1">
            <span>● Green: Authentic payloads</span>
            <span>● Orange: Padding bytes obfuscation</span>
          </div>
        </div>
      </div>

      {/* Core Charts and Grid (col span 8) */}
      <div className="lg:col-span-8 flex flex-col gap-6 h-full min-h-[550px]">
        
        {/* Real-time statistics counters row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 shrink-0">
          {[
            { label: "Frames Sent", value: stats.packetsSent, color: "text-zinc-300" },
            { label: "Bytes Pipe", value: `${(stats.bytesSent / 1024).toFixed(2)} KB`, color: "text-emerald-400" },
            { label: "Padding Bytes", value: `${(stats.paddingBytesSent / 1024).toFixed(2)} KB`, color: "text-amber-500" },
            { label: "Echoes Rep", value: stats.echoesReceived, color: "text-blue-400" }
          ].map((card, i) => (
            <div key={i} className="bg-zinc-900 border border-zinc-805 rounded-xl p-4 flex flex-col font-mono">
              <span className="text-zinc-500 text-[9px] uppercase tracking-wider mb-1">{card.label}</span>
              <span className={`text-sm font-bold block ${card.color}`}>{card.value}</span>
            </div>
          ))}
        </div>

        {/* Dynamic Charts row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 shrink-0">
          
          {/* Chart 1: Throughput */}
          <div className="bg-zinc-900 border border-zinc-850 rounded-xl p-5 shadow-lg flex flex-col gap-3">
            <h4 className="text-zinc-300 font-display font-medium text-xs tracking-tight flex items-center gap-1.5">
              <Activity size={14} className="text-emerald-500" />
              Dynamic Pipe Throughput
            </h4>
            <div className="bg-zinc-950 border border-zinc-800/80 rounded-lg p-2.5 h-24 flex items-center justify-center relative">
              <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} className="w-full h-full overflow-visible">
                <polyline
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2"
                  points={pointsString}
                  className="transition-all duration-300"
                />
              </svg>
              <div className="absolute top-2 left-2.5 font-mono text-[9px] text-zinc-500">
                Peak: {Math.round(maxVal / 1024)} KB/s
              </div>
            </div>
          </div>

          {/* Chart 2: Version distributions */}
          <div className="bg-zinc-900 border border-zinc-850 rounded-xl p-5 shadow-lg flex flex-col gap-3">
            <h4 className="text-zinc-300 font-display font-medium text-xs tracking-tight flex items-center gap-1.5">
              <Layers size={14} className="text-emerald-500" />
              Streams Version Distribution
            </h4>
            <div className="bg-zinc-950 border border-zinc-800/80 rounded-lg p-3 h-24 flex gap-5 items-end justify-center font-mono text-[9px] text-zinc-400">
              {Object.entries(activeVersionDistribution).map(([ver, val]) => {
                const values = Object.values(activeVersionDistribution) as number[];
                const maxVal = Math.max(...values, 1);
                const heightPercent = Math.max(8, ((val as number) / maxVal) * 100);
                return (
                  <div key={ver} className="flex-1 flex flex-col items-center gap-1.5">
                    <span className="text-[9px] font-bold text-zinc-400">{val}</span>
                    <div
                      style={{ height: `${heightPercent}%` }}
                      className={`w-full min-h-[4px] rounded-t transition-all ${
                        ver === "1" ? "bg-emerald-500" :
                        ver === "4" ? "bg-blue-500" :
                        ver === "6" ? "bg-indigo-500" :
                        "bg-zinc-700"
                      }`}
                    />
                    <span className="text-[8px] font-bold text-zinc-500">v{ver}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Animated dynamic grid tracking active packages (scrollable) */}
        <div className="bg-zinc-950 border border-zinc-900 flex-1 rounded-xl shadow-2xl flex flex-col overflow-hidden">
          <div className="bg-zinc-900 border-b border-zinc-805 px-4 py-3 flex items-center gap-2 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-[11px] font-mono text-zinc-400 font-medium">Example Flood Client: std_out traffic observer</span>
          </div>

          <div className="flex-1 p-5 overflow-y-auto font-mono text-[11px] space-y-2 terminal-scrollbar">
            {activePackets.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-zinc-650 italic">
                <ShieldAlert size={32} className="text-zinc-800 mb-2 font-mono" />
                <span>Await flood sequence launcher...</span>
              </div>
            ) : (
              activePackets.map((pkt) => (
                <div key={pkt.id} className="flex justify-between items-center py-2 px-3 bg-zinc-904 border border-zinc-900 rounded-lg">
                  <div className="flex gap-4 items-center">
                    <span className="text-emerald-400 font-bold font-mono">⚡ [Flood Snd]</span>
                    <span className="text-zinc-500 text-[10px]">pkt_id: #{pkt.id}</span>
                  </div>
                  <div className="flex gap-4 items-center text-zinc-400 text-[10px]">
                    <span className="bg-zinc-900 px-2 py-0.5 rounded text-[10px]">
                      Version {pkt.version}
                    </span>
                    <span>Bytes: <strong className="text-emerald-400">{pkt.size}B</strong></span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
