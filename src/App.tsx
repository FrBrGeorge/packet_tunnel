import React, { useState } from "react";
import CodebaseViewer from "./components/CodebaseViewer";
import PlayboardSimulator from "./components/PlayboardSimulator";
import TestSuiteRunner from "./components/TestSuiteRunner";
import FloodDashboard from "./components/FloodDashboard";
import { 
  Terminal, ShieldCheck, FileCode2, Zap, Cpu, Flame, ExternalLink, Library, HelpCircle
} from "lucide-react";

type ActiveTab = "playboard" | "codebase" | "tests" | "flood";

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("playboard");

  const navigationItems = [
    { id: "playboard" as ActiveTab, label: "Tunnel Playboard", icon: Zap, desc: "Interactive client-server gateway simulator" },
    { id: "codebase" as ActiveTab, label: "Package Codebase", icon: FileCode2, desc: "Explore written Python asyncio files on disk" },
    { id: "tests" as ActiveTab, label: "Test Suite Hub", icon: ShieldCheck, desc: "Simulated unittest suite runners and assertions" },
    { id: "flood" as ActiveTab, label: "Flood Dashboard", icon: Flame, desc: "Example high-capacity flood analyzer" }
  ];

  return (
    <div id="application-root" className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans select-none antialiased">
      
      {/* 1. Global Navigation Top Header */}
      <header className="bg-zinc-900/40 border-b border-zinc-900 px-6 py-4.5 shrink-0 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-emerald-950/50 border border-emerald-500/30 p-2.5 rounded-xl shadow-inner shadow-black/40">
              <Cpu className="text-emerald-400 w-5 h-5 animate-pulse-ring" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-display font-bold text-zinc-100 tracking-tight">
                  Packet Tunneling Gateway
                </h1>
                <span className="bg-zinc-800 text-zinc-400 font-mono text-[9px] px-1.5 py-0.5 rounded font-medium select-none border border-zinc-700/50">
                  v0.0.1
                </span>
                <span className="bg-emerald-950 text-emerald-400 font-mono text-[9px] px-1.5 py-0.5 rounded font-medium select-none border border-emerald-900/50">
                  Python Package Ready
                </span>
              </div>
              <p className="text-zinc-500 text-[11px] font-medium mt-0.5">
                High-performance packet multiplexing over TCP SSL with dynamic bunching and obfuscative padding
              </p>
            </div>
          </div>

          {/* Quick links header */}
          <div className="flex gap-3 items-center text-[10px] font-mono leading-none">
            <div className="text-zinc-500 bg-zinc-950 border border-zinc-900 px-3 py-1.5 rounded-lg flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span>TLS: CS6/EF EXPEDITED FORWARDING</span>
            </div>
          </div>
        </div>
      </header>

      {/* 2. Primary Tabs Selector Area */}
      <div className="bg-zinc-950 border-b border-zinc-900 px-6 shrink-0 relative">
        <div className="max-w-7xl mx-auto flex overflow-x-auto gap-1 py-2 lg:py-2.5 terminal-scrollbar select-none">
          {navigationItems.map((item) => {
            const isActive = activeTab === item.id;
            const Icon = item.icon;
            return (
              <button
                id={`tab-select-${item.id}`}
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-mono font-medium transition cursor-pointer ${
                  isActive
                    ? "bg-zinc-900 border-zinc-800 text-emerald-400"
                    : "bg-transparent border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/40"
                }`}
              >
                <Icon size={14} className={isActive ? "text-emerald-400" : "text-zinc-500"} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Main Dashboard Workspace Layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-5 md:p-6 overflow-hidden">
        {/* Render selected workspace tabs */}
        {activeTab === "playboard" && <PlayboardSimulator />}
        {activeTab === "codebase" && <CodebaseViewer />}
        {activeTab === "tests" && <TestSuiteRunner />}
        {activeTab === "flood" && <FloodDashboard />}
      </main>

      {/* 4. Humble bottom marginal credits bar */}
      <footer className="bg-zinc-950 border-t border-zinc-900/40 px-6 py-4 shrink-0 text-zinc-600 font-mono text-[10px]">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-3">
          <p>
            Secure Multiplex Tunneling Protocol · Compiled via Python 3.8+ asyncio setuptools & SSL TCP.
          </p>
          <div className="flex gap-4">
            <span className="text-zinc-700">Port Ingress: 3000 (Proxy mapped)</span>
            <span className="text-zinc-500">Built in Google AI Studio</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
