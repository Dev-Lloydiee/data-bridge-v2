import React from 'react';
import InfoTooltip from './InfoTooltip';

export default function LogsTab({
  telemetryLogs,
  pipelines,
  logFilter,
  selectedPipelineLogFilter,
  logsClearedTimestamp,
  terminalEndRef,
  onLogFilterChange,
  onSelectedPipelineLogFilterChange,
  onClearLogs,
  onSetActiveTab
}) {
  return (
    <div className="flex flex-col h-[calc(100vh-6.5rem)] bg-zinc-950 border border-zinc-800 rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="h-12 border-b border-zinc-800 px-4 flex items-center justify-between bg-zinc-900/30 select-none">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mr-2 flex items-center select-none">
            Level Filter
            <InfoTooltip text="Real-time engine telemetry and sync activity log stream filtered by category." />
          </span>
          <button
            onClick={() => onLogFilterChange('ALL')}
            className={`px-2.5 py-1 rounded text-[10px] font-bold ${
              logFilter === 'ALL' ? 'bg-zinc-850 text-zinc-100 border border-zinc-700' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            All Output
          </button>
          <button
            onClick={() => onLogFilterChange('ERROR')}
            className={`px-2.5 py-1 rounded text-[10px] font-bold ${
              logFilter === 'ERROR' ? 'bg-red-50 text-red-800 border border-red-200' : 'text-zinc-500 hover:text-zinc-100'
            }`}
          >
            Errors Only
          </button>
          <button
            onClick={() => onLogFilterChange('SUCCESS')}
            className={`px-2.5 py-1 rounded text-[10px] font-bold ${
              logFilter === 'SUCCESS' ? 'bg-green-50 text-green-800 border border-green-200' : 'text-zinc-500 hover:text-zinc-100'
            }`}
          >
            Verbose Success
          </button>
          <div className="w-px h-4 bg-zinc-800 mx-1"></div>
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mr-1 select-none">Pipeline</span>
          <select
            value={selectedPipelineLogFilter}
            onChange={e => onSelectedPipelineLogFilterChange(e.target.value)}
            className="px-2 py-1 rounded text-[10px] font-bold bg-zinc-900 border border-zinc-800 text-zinc-300 cursor-pointer appearance-none focus:outline-none focus:border-zinc-600 transition-colors"
          >
            <option value="ALL">All Pipelines</option>
            {pipelines.map(p => (
              <option key={p.pipeline_id} value={p.pipeline_id}>{p.name || p.pipeline_id}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-[10px] text-zinc-500 font-mono">
            Displaying {
              telemetryLogs.filter(l => {
                const matchesLevel = logFilter === 'ALL' || l.status === logFilter;
                const matchesPipeline = selectedPipelineLogFilter === 'ALL' || l.pipeline_id === selectedPipelineLogFilter || l.pipelineId === selectedPipelineLogFilter;
                const logTime = l.executed_at ? new Date(l.executed_at).getTime() : (l.timestamp ? new Date(l.timestamp).getTime() : 0);
                return matchesLevel && matchesPipeline && (!isNaN(logTime) && logTime > logsClearedTimestamp);
              }).length
            } trace records
          </div>
          <button
            type="button"
            onClick={onClearLogs}
            className="px-2.5 py-1 rounded bg-zinc-900 border border-zinc-800 text-[10px] font-bold text-zinc-300 hover:text-zinc-50 hover:bg-zinc-850 transition-all cursor-pointer select-none"
          >
            Clear Logs
          </button>
        </div>
      </div>

      {/* Console logs */}
      <div className="flex-1 p-4 bg-[#141210] font-mono text-[11px] leading-relaxed overflow-y-auto flex flex-col gap-1">
        {(() => {
          const filtered = telemetryLogs.filter(l => {
            const matchesLevel = logFilter === 'ALL' || l.status === logFilter;
            const matchesPipeline = selectedPipelineLogFilter === 'ALL' || l.pipeline_id === selectedPipelineLogFilter || l.pipelineId === selectedPipelineLogFilter;
            const logTime = l.executed_at ? new Date(l.executed_at).getTime() : (l.timestamp ? new Date(l.timestamp).getTime() : 0);
            return matchesLevel && matchesPipeline && (!isNaN(logTime) && logTime > logsClearedTimestamp);
          });
          if (filtered.length === 0) {
            return (
              <div className="text-stone-500 italic p-2 select-none">
                &gt; Console initialized. Awaiting pipeline synchronization events...
              </div>
            );
          }
          return filtered
            .slice()
            .reverse()
            .map((l, idx) => (
              <div
                key={idx}
                className={`py-1 px-2.5 rounded border border-transparent flex items-start gap-2 ${
                  l.status === 'ERROR'
                    ? 'bg-red-950/20 text-red-400 border-red-950/40'
                    : 'bg-stone-900/40 text-stone-350 border-stone-900/10'
                }`}
              >
                <span className="text-stone-500 shrink-0 select-none">
                  [{new Date(l.executed_at || l.timestamp).toLocaleTimeString()}]
                </span>
                <span className={`font-bold shrink-0 select-none ${
                  l.status === 'ERROR' ? 'text-red-400' : 'text-green-400'
                }`}>
                  [{l.status}]
                </span>
                <div className="flex-1">
                  {l.status === 'ERROR' ? (
                    <span className="text-stone-300">
                      Pipeline <span className="font-bold text-stone-100 underline cursor-pointer" onClick={() => onSetActiveTab('pipelines')}>{l.pipelineId}</span> encountered a connection/synchronization fault: <span className="italic">{l.errorMessage || l.error_message}</span>
                    </span>
                  ) : (
                    <span className="text-stone-300">
                      Pipeline <span className="font-bold text-stone-100 underline cursor-pointer" onClick={() => onSetActiveTab('pipelines')}>{l.pipelineId}</span> synced successfully. Direction: <span className="text-blue-400 uppercase font-semibold">{l.direction}</span>. Processed <span className="text-stone-100 font-bold">{l.recordsProcessed || l.records_processed}</span> records in <span className="text-stone-400 font-semibold">{l.durationMs || l.execution_duration_ms}ms</span>.
                    </span>
                  )}
                </div>
              </div>
            ))
        })()}
        <div ref={terminalEndRef} />
      </div>
    </div>
  );
}
