import React, { useState } from "react";
import { pythonPackageFiles, CodeFile } from "../data/package_code";
import { Folder, FileCode, Check, Copy, Search, Info } from "lucide-react";

export default function CodebaseViewer() {
  const [selectedFile, setSelectedFile] = useState<CodeFile>(pythonPackageFiles[0]);
  const [searchTerm, setSearchTerm] = useState("");
  const [copied, setCopied] = useState(false);

  // Filter files by search search query
  const filteredFiles = pythonPackageFiles.filter(
    (f) =>
      f.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      f.path.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleCopy = () => {
    navigator.clipboard.writeText(selectedFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div id="codebase-viewer" className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-[calc(100vh-220px)] min-h-[550px]">
      {/* Left File Drawer list */}
      <div className="lg:col-span-1 bg-zinc-900 border border-zinc-805 rounded-xl p-4 flex flex-col gap-3 shadow-md">
        <div className="flex items-center gap-2 px-1 text-zinc-400 font-display font-medium text-sm">
          <Folder size={16} className="text-zinc-500" />
          <span>Package Workspace Files</span>
        </div>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-[11px] text-zinc-500" />
          <input
            id="file-search-input"
            type="text"
            placeholder="Search files..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-300 focus:outline-none focus:border-emerald-600 transition"
          />
        </div>
        <div className="flex-1 overflow-y-auto pr-1 flex flex-col gap-1 terminal-scrollbar">
          {filteredFiles.map((file) => {
            const isSelected = file.path === selectedFile.path;
            return (
              <button
                id={`file-btn-${file.name.replace(/[\/\.]/g, "-")}`}
                key={file.path}
                onClick={() => {
                  setSelectedFile(file);
                  setCopied(false);
                }}
                className={`w-full flex items-center gap-2.5 text-left px-3 py-2.5 rounded-lg text-xs transition duration-150 ${
                  isSelected
                    ? "bg-emerald-950/40 text-emerald-400 border border-emerald-900/50"
                    : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40 border border-transparent"
                }`}
              >
                <FileCode size={14} className={isSelected ? "text-emerald-400" : "text-zinc-500"} />
                <div className="flex-1 min-w-0">
                  <p className="font-mono font-medium truncate">{file.name}</p>
                </div>
              </button>
            );
          })}
          {filteredFiles.length === 0 && (
            <div className="text-center py-8 text-zinc-500 text-xs">No files matched search.</div>
          )}
        </div>

        {/* Selected file brief metadata */}
        <div className="bg-zinc-950 border border-zinc-800/80 rounded-lg p-3 flex gap-2 text-[11px] leading-relaxed text-zinc-400">
          <Info size={14} className="text-emerald-500 shrink-0 mt-0.5" />
          <div>
            <p className="font-mono font-semibold text-zinc-300 mb-0.5">{selectedFile.name}</p>
            <p>{selectedFile.description}</p>
          </div>
        </div>
      </div>

      {/* Right Code Display */}
      <div className="lg:col-span-3 bg-zinc-950 border border-zinc-900 rounded-xl flex flex-col overflow-hidden shadow-2xl relative">
        {/* Title Bar */}
        <div className="flex justify-between items-center bg-zinc-900 border-b border-zinc-800/80 px-4 py-3 shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
            <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
            <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
            <span className="text-[11px] font-mono text-zinc-400 ml-2">{selectedFile.path}</span>
          </div>
          <button
            id="copy-code-btn"
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800/50 border border-zinc-700 hover:bg-zinc-800 hover:text-white text-zinc-300 text-xs font-medium rounded-lg transition-all"
          >
            {copied ? (
              <>
                <Check size={13} className="text-emerald-400" />
                <span className="text-emerald-400 text-[11px]">Copied!</span>
              </>
            ) : (
              <>
                <Copy size={13} />
                <span className="text-[11px]">Copy Source</span>
              </>
            )}
          </button>
        </div>

        {/* Source Box */}
        <div className="flex-1 overflow-auto bg-zinc-950 font-mono text-xs leading-6 p-4 terminal-scrollbar text-zinc-350 select-text">
          <div className="flex float-left min-w-full">
            {/* Line Gutter Numbers */}
            <div className="right-0 top-0 select-none text-zinc-600 text-right pr-4 border-r border-zinc-900 mr-4 font-mono text-[11px] shrink-0">
              {selectedFile.content.split("\n").map((_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            {/* Code Content */}
            <pre className="flex-1 whitespace-pre pl-1 text-[11px] overflow-x-auto text-zinc-305 font-mono">
              {selectedFile.content}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
