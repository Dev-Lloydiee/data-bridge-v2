import React from 'react';
import {
  Activity,
  Shuffle,
  ArrowRight
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import InfoTooltip from './InfoTooltip';

export default function DashboardTab({
  systemTime,
  todayStats,
  systemActive,
  connectors,
  pipelines,
  telemetryLogs,
  throughputData,
  timeframe,
  onTimeframeChange,
  onSetActiveTab,
  onSetSelectedPipelineLogFilter
}) {
  const totalProcessed = todayStats.totalProcessed;
  const avgDuration = todayStats.avgDuration;
  const todayErrorCount = todayStats.errorCount;
  const haltedCount = pipelines.filter(p => p.is_active === 1 && telemetryLogs.find(l => l.pipeline_id === p.pipeline_id || l.pipelineId === p.pipeline_id)?.status === 'ERROR').length;
  const activePipelinesCount = pipelines.filter(p => p.is_active === 1).length;

  let systemStatusText = 'Standby';
  let systemStatusBg = 'bg-zinc-500';
  let isSystemBlinking = false;

  if (!systemActive) {
    systemStatusText = 'Halted';
    systemStatusBg = 'bg-orange-500';
    isSystemBlinking = false;
  } else if (connectors.length === 0) {
    systemStatusText = 'No Pools';
    systemStatusBg = 'bg-zinc-400';
    isSystemBlinking = false;
  } else if (activePipelinesCount === 0) {
    systemStatusText = 'Standby';
    systemStatusBg = 'bg-blue-500';
    isSystemBlinking = false;
  } else if (haltedCount > 0) {
    systemStatusText = 'Faulted';
    systemStatusBg = 'bg-red-500';
    isSystemBlinking = true;
  } else {
    systemStatusText = 'Syncing';
    systemStatusBg = 'bg-green-500';
    isSystemBlinking = true;
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Dashboard Sub-Header with Clock */}
      <div className="flex items-center justify-between bg-zinc-900/20 border border-zinc-800 rounded-lg p-3 select-none">
        <div>
          <h2 className="text-xs font-bold text-zinc-200 uppercase tracking-wider flex items-center">
            Sync Control Center
            <InfoTooltip text="Stateless-to-Source Checkpoint-Driven Database Synchronizer dashboard." />
          </h2>
          <p className="text-[10px] text-zinc-500 mt-0.5 font-medium">Real-time stateless database synchronization activity</p>
        </div>
        <div className="text-right">
          <div className="text-xs font-black text-zinc-200 font-mono">
            {systemTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>
          <div className="text-[9px] font-bold text-zinc-500 uppercase tracking-wider mt-0.5">
            {systemTime.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          </div>
        </div>
      </div>

      {/* Telemetry Grid */}
      <div className="grid grid-cols-4 gap-3 select-none">
        <div className="bg-zinc-900/40 border border-zinc-800 rounded-lg p-4 flex flex-col justify-between">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider flex items-center">
            Status Indicator
            <InfoTooltip text="Active sync status showing node network connection health." />
          </span>
          <div className="flex items-center gap-2 mt-2">
            <span className="relative flex h-2 w-2">
              {isSystemBlinking && (
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${systemStatusBg} opacity-75`}></span>
              )}
              <span className={`relative inline-flex rounded-full h-2 w-2 ${systemStatusBg}`}></span>
            </span>
            <span className="text-sm font-bold text-zinc-200">{systemStatusText}</span>
          </div>
        </div>
        <div className="bg-zinc-900/40 border border-zinc-800 rounded-lg p-4 flex flex-col justify-between">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider flex items-center">
            Total Transferred (Today)
            <InfoTooltip text="Total records synchronized across all active pipeline loops since midnight today." />
          </span>
          <span className="text-2xl font-black mt-2 text-zinc-100">{totalProcessed} <span className="text-xs text-zinc-500 font-normal">recs</span></span>
        </div>
        <div className="bg-zinc-900/40 border border-zinc-800 rounded-lg p-4 flex flex-col justify-between">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider flex items-center">
            Avg Latency (Today)
            <InfoTooltip text="Average round-trip duration in milliseconds to query and apply changes today." />
          </span>
          <span className="text-2xl font-black mt-2 text-zinc-100">{avgDuration} <span className="text-xs text-zinc-500 font-normal">ms</span></span>
        </div>
        <div className="bg-zinc-900/40 border border-zinc-800 rounded-lg p-4 flex flex-col justify-between">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider flex items-center">
            Failures (Today)
            <InfoTooltip text="Total synchronization faults or connection timeout errors recorded today." align="right" />
          </span>
          <span className={`text-2xl font-black mt-2 ${todayErrorCount > 0 ? 'text-red-500' : 'text-zinc-100'}`}>{todayErrorCount}</span>
        </div>
      </div>

      {/* Chart */}
      <div className="bg-zinc-900/30 border border-zinc-800 rounded-lg p-4">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center">
            Throughput Timeline (Records / Second)
            <InfoTooltip text="Real-time count of records successfully synchronized across the selected timeframe." />
          </h3>
          <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 p-0.5 rounded">
            {[
              { label: '30m', value: '30m' },
              { label: '1h', value: '1h' },
              { label: '4h', value: '4h' },
              { label: '12h', value: '12h' },
              { label: '24h', value: '24h' },
              { label: 'Today', value: 'today' }
            ].map(opt => (
              <button
                key={opt.value}
                onClick={() => onTimeframeChange(opt.value)}
                className={`px-2 py-0.5 rounded-[3px] text-[9px] font-bold transition-all cursor-pointer ${
                  timeframe === opt.value
                    ? 'bg-zinc-900 text-zinc-200 border border-zinc-800 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-350 border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={throughputData}>
              <defs>
                <linearGradient id="colorRecs" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#1E2E4A" stopOpacity={0.15}/>
                  <stop offset="95%" stopColor="#1E2E4A" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E6DFD4" />
              <XAxis dataKey="time" stroke="#7A7266" fontSize={10} />
              <YAxis stroke="#7A7266" fontSize={10} allowDecimals={false} />
              <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', border: '1px solid #E6DFD4', borderRadius: '4px' }} labelStyle={{ color: '#7A7266', fontSize: '10px' }} itemStyle={{ color: '#1C1710', fontSize: '12px' }} />
              <Area type="monotone" dataKey="records" stroke="#1E2E4A" fillOpacity={1} fill="url(#colorRecs)" strokeWidth={1.5} name="Records Synced" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Active Pipeline Dashboard List */}
      <div className="bg-zinc-900/30 border border-zinc-800 rounded-lg p-4">
        <h3 className="text-xs font-bold text-zinc-400 mb-4 uppercase tracking-wider flex items-center">
          Synchronizer Pipeline Threads
          <InfoTooltip text="Background thread runners responsible for checking database mutations and syncing records." position="top" />
        </h3>
        <div className="flex flex-col gap-2">
          {pipelines.length === 0 ? (
            <div className="bg-zinc-950/20 border border-zinc-800 rounded-lg p-5 flex flex-col items-center justify-center text-center gap-3">
              <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-full text-zinc-400">
                <Shuffle className="w-5 h-5 text-blue-500 animate-pulse" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-zinc-250 uppercase tracking-wider">Awaiting Sync Pipelines</h4>
                <p className="text-[11px] text-zinc-500 mt-1 max-w-sm mx-auto leading-normal">
                  No pipeline threads are currently configured. Follow these steps to map and synchronize data:
                </p>
              </div>
              <div className="flex gap-2 text-[10px] text-zinc-400 font-bold uppercase tracking-wide mt-2">
                <span className="px-2 py-0.5 bg-zinc-900 border border-zinc-800 rounded">1. Connect Pools</span>
                <span className="px-2 py-0.5 bg-zinc-900 border border-zinc-800 rounded">2. Map Fields</span>
                <span className="px-2 py-0.5 bg-zinc-900 border border-zinc-800 rounded">3. Start Sync</span>
              </div>
            </div>
          ) : (
            pipelines.map(p => {
              const lastLog = telemetryLogs.find(l => l.pipeline_id === p.pipeline_id || l.pipelineId === p.pipeline_id);
              return (
                <div key={p.pipeline_id} className="flex items-center justify-between p-3 bg-zinc-900/60 border border-zinc-800 rounded-md">
                  <div>
                    <div className="text-xs font-bold text-zinc-200">{p.name}</div>
                    <div className="text-[10px] text-zinc-500 mt-1">{p.local_entity} <ArrowRight className="inline w-3 h-3 mx-1" /> {p.cloud_entity}</div>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <div className="text-[10px] font-bold text-zinc-400">Interval</div>
                      <div className="text-xs text-zinc-300 font-medium">{p.sync_interval_ms / 1000}s</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-bold text-zinc-400">Last Telemetry</div>
                      <div className="text-xs text-zinc-300 font-medium">
                        {lastLog ? `${lastLog.records_processed} recs (${lastLog.execution_duration_ms}ms)` : 'n/a'}
                      </div>
                    </div>
                    <span
                      onClick={() => {
                        onSetSelectedPipelineLogFilter(p.pipeline_id);
                        onSetActiveTab('logs');
                      }}
                      title="Click to view logs for this pipeline"
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase border cursor-pointer transition-all hover:scale-105 ${
                      p.is_active === 1
                        ? !systemActive
                          ? 'bg-orange-950/20 text-orange-500 border-orange-900/30'
                          : lastLog?.status === 'ERROR'
                            ? 'bg-red-950/20 text-red-500 border-red-900/30'
                            : 'bg-green-950 text-green-400 border-green-900/30'
                        : 'bg-zinc-850 text-zinc-500 border-zinc-800'
                    }`}>
                      {p.is_active === 1
                        ? !systemActive
                          ? 'Halted'
                          : lastLog?.status === 'ERROR'
                            ? 'Faulted'
                            : 'Active'
                        : 'Disabled'}
                    </span>
                    {p.is_active === 1 && lastLog?.status === 'ERROR' && (
                      <InfoTooltip text={lastLog.error_message || lastLog.errorMessage || 'Connection or synchronization fault detected.'} position="top" />
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
