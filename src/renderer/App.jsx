import React, { useState, useEffect, useRef } from 'react';
import {
  Database,
  Activity,
  Shuffle,
  Terminal,
  Settings,
  Plus,
  Trash2,
  Check,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Search,
  Code,
  Sparkles,
  RefreshCw,
  Power,
  ChevronRight,
  HelpCircle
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

function InfoTooltip({ text, position = 'bottom', align = 'center' }) {
  const isTop = position === 'top';
  const isRight = align === 'right';
  return (
    <div className="relative inline-flex items-center ml-1.5 group select-none">
      <HelpCircle className="w-3.5 h-3.5 text-zinc-500 hover:text-zinc-300 cursor-help transition-colors" />
      <div className={`absolute hidden group-hover:block w-48 p-2 bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-300 rounded shadow-xl z-50 text-center normal-case font-normal leading-normal whitespace-normal pointer-events-none ${
        isTop ? 'bottom-full mb-2' : 'top-full mt-2'
      } ${
        isRight ? 'right-0' : 'left-1/2 -translate-x-1/2'
      }`}>
        <div className={`absolute border-4 border-transparent ${
          isTop ? 'top-full border-t-zinc-900' : 'bottom-full border-b-zinc-900'
        } ${
          isRight ? 'right-1.5' : 'left-1/2 -translate-x-1/2'
        }`}></div>
        {text}
      </div>
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [systemActive, setSystemActive] = useState(true);

  // States
  const [connectors, setConnectors] = useState([]);
  const [pipelines, setPipelines] = useState([]);
  const [telemetryLogs, setTelemetryLogs] = useState([]);
  const [throughputData, setThroughputData] = useState([]);
  const [timeframe, setTimeframe] = useState('30m');
  const timeframeRef = useRef('30m');
  const [todayStats, setTodayStats] = useState({ totalProcessed: 0, avgDuration: 0, errorCount: 0 });
  const [systemTime, setSystemTime] = useState(new Date());
  const [logsClearedTimestamp, setLogsClearedTimestamp] = useState(0);

  // Keep timeframeRef synchronized
  useEffect(() => {
    timeframeRef.current = timeframe;
  }, [timeframe]);

  // Clock tick effect
  useEffect(() => {
    const timer = setInterval(() => {
      setSystemTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Form states
  const [connectorForm, setConnectorForm] = useState({
    id: '',
    name: '',
    db_type: 'postgres',
    config: {}
  });
  const [isEditingConnector, setIsEditingConnector] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testLoading, setTestLoading] = useState(false);

  const [pipelineForm, setPipelineForm] = useState({
    pipeline_id: '',
    name: '',
    sync_direction: 'local-to-cloud',
    source_connector_id: '',
    target_connector_id: '',
    local_entity: '',
    cloud_entity: '',
    conflict_policy: 'last-write-wins',
    sync_interval_ms: 10000,
    mapping_rules: [],
    is_active: 1
  });
  const [mappingInput, setMappingInput] = useState({ localField: '', cloudField: '' });
  const [sourceSchema, setSourceSchema] = useState([]);
  const [targetSchema, setTargetSchema] = useState([]);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [connectorEntities, setConnectorEntities] = useState({});
  const [entitiesLoading, setEntitiesLoading] = useState({});

  const [logFilter, setLogFilter] = useState('ALL');
  const [selectedPipelineLogFilter, setSelectedPipelineLogFilter] = useState('ALL');
  const terminalEndRef = useRef(null);

  // Form Validation Selectors
  const isConnectorInvalid =
    !connectorForm.name.trim() ||
    (connectorForm.db_type === 'mongodb' && (!connectorForm.config.uri || !connectorForm.config.database)) ||
    (['firestore', 'firebase_rtdb'].includes(connectorForm.db_type) &&
      (!connectorForm.config.projectId || !connectorForm.config.clientEmail || !connectorForm.config.privateKey ||
       (connectorForm.db_type === 'firebase_rtdb' && !connectorForm.config.databaseURL))) ||
    ((connectorForm.db_type === 'postgres' || connectorForm.db_type === 'mssql') &&
      (!connectorForm.config.host || !connectorForm.config.database || (!connectorForm.config.user && !connectorForm.config.username)));

  const isIntrospectionInvalid =
    !pipelineForm.source_connector_id ||
    !pipelineForm.target_connector_id ||
    pipelineForm.source_connector_id === pipelineForm.target_connector_id ||
    !pipelineForm.local_entity.trim() ||
    !pipelineForm.cloud_entity.trim();

  const isPipelineInvalid =
    isIntrospectionInvalid ||
    !pipelineForm.name.trim() ||
    pipelineForm.mapping_rules.length === 0;

  const isAutoMatchInvalid = sourceSchema.length === 0 || targetSchema.length === 0;

  const loadChartData = async (tf) => {
    try {
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const data = await window.electronAPI.getTelemetryLogs(tf || timeframeRef.current, startOfToday.toISOString());
      setThroughputData(data);
    } catch (err) {
      console.error('Failed to load chart data:', err);
    }
  };

  const loadTodayStats = async () => {
    try {
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const stats = await window.electronAPI.getTodayStats(startOfToday.toISOString());
      setTodayStats(stats);
    } catch (err) {
      console.error('Failed to load today stats:', err);
    }
  };

  // Load baseline data on mount
  useEffect(() => {
    loadConnectors();
    loadPipelines();
    loadTelemetryLogs();
    loadChartData(timeframeRef.current);
    loadTodayStats();

    const fetchEngineStatus = async () => {
      try {
        const active = await window.electronAPI.getEngineStatus();
        setSystemActive(active);
      } catch (err) {
        console.error('Failed to get engine status:', err);
      }
    };
    fetchEngineStatus();

    // Subscribe to live log telemetry
    const unsubscribe = window.electronAPI.onLogStream((log) => {
      // Append raw log to trace list
      setTelemetryLogs(prev => [log, ...prev].slice(0, 150));
      // Reload chart and today statistics to show new synchronized records
      loadChartData(timeframeRef.current);
      loadTodayStats();
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Reload chart data whenever timeframe changes
  useEffect(() => {
    loadChartData(timeframe);
  }, [timeframe]);

  // Auto scroll logs
  useEffect(() => {
    if (activeTab === 'logs' && terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [telemetryLogs, activeTab]);

  const loadConnectors = async () => {
    try {
      const data = await window.electronAPI.listConnectors();
      setConnectors(data);
      prefetchConnectorEntities(data);
    } catch (err) {
      console.error(err);
    }
  };

  const prefetchConnectorEntities = async (connectorList) => {
    for (const c of connectorList) {
      setEntitiesLoading(prev => ({ ...prev, [c.id]: true }));
      try {
        window.electronAPI.listEntities(c.id).then((entities) => {
          setConnectorEntities(prev => ({
            ...prev,
            [c.id]: entities
          }));
        }).catch(err => {
          console.warn(`[Background] Failed to prefetch entities for connector ${c.id}:`, err);
        }).finally(() => {
          setEntitiesLoading(prev => ({ ...prev, [c.id]: false }));
        });
      } catch (err) {
        setEntitiesLoading(prev => ({ ...prev, [c.id]: false }));
      }
    }
  };

  const loadPipelines = async () => {
    try {
      const data = await window.electronAPI.listPipelines();
      setPipelines(data);
    } catch (err) {
      console.error(err);
    }
  };

  const loadTelemetryLogs = async () => {
    try {
      const data = await window.electronAPI.getTelemetryLogs(100);
      setTelemetryLogs(data);
    } catch (err) {
      console.error(err);
    }
  };

  const handleClearLogs = async () => {
    console.log('[Frontend] Clearing logs console display persistently');
    try {
      await window.electronAPI.clearTelemetryLogs();
      setTelemetryLogs([]);
      setLogsClearedTimestamp(Date.now());
    } catch (err) {
      console.error('Failed to clear logs persistently:', err);
    }
  };

  // --- Connector operations ---
  const handleTestConnector = async () => {
    setTestLoading(true);
    setTestResult(null);
    try {
      const result = await window.electronAPI.testConnector({
        id: connectorForm.id,
        db_type: connectorForm.db_type,
        config: connectorForm.config
      });
      setTestResult(result);
    } catch (err) {
      setTestResult({ success: false, error: err.message });
    } finally {
      setTestLoading(false);
    }
  };

  const handleSaveConnector = async (e) => {
    e.preventDefault();
    if (!connectorForm.name) return;
    const cid = connectorForm.id || 'conn_' + Math.random().toString(36).substring(2, 9);
    try {
      await window.electronAPI.saveConnector({
        ...connectorForm,
        id: cid
      });
      loadConnectors();
      setConnectorForm({ id: '', name: '', db_type: 'postgres', config: {} });
      setIsEditingConnector(false);
      setTestResult(null);
    } catch (err) {
      alert('Error saving connector: ' + err.message);
    }
  };

  const handleDeleteConnector = async (id) => {
    if (!confirm('Are you sure you want to delete this database connector pool?')) return;
    try {
      await window.electronAPI.deleteConnector(id);
      loadConnectors();
    } catch (err) {
      alert(err.message);
    }
  };

  // --- Pipeline operations ---
  const handleTogglePipeline = async (id) => {
    try {
      await window.electronAPI.togglePipeline(id);
      loadPipelines();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeletePipeline = async (id) => {
    if (!confirm('Are you sure you want to delete this pipeline?')) return;
    try {
      await window.electronAPI.deletePipeline(id);
      loadPipelines();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleSelectLocalConnector = (connectorId) => {
    setPipelineForm(prev => ({ ...prev, source_connector_id: connectorId, local_entity: '' }));
    setSourceSchema([]);
  };

  const handleSelectCloudConnector = (connectorId) => {
    setPipelineForm(prev => ({ ...prev, target_connector_id: connectorId, cloud_entity: '' }));
    setTargetSchema([]);
  };

  const handleLoadSchemas = async () => {
    if (!pipelineForm.source_connector_id || !pipelineForm.target_connector_id) {
      alert('Please select both relational and document databases.');
      return;
    }
    if (!pipelineForm.local_entity || !pipelineForm.cloud_entity) {
      alert('Please specify both relational table and document collection targets.');
      return;
    }

    setSchemaLoading(true);
    try {
      // Find connectors db_types
      const srcConn = connectors.find(c => c.id === pipelineForm.source_connector_id);
      const tgtConn = connectors.find(c => c.id === pipelineForm.target_connector_id);

      // Local is relational type, Cloud is document type
      const localConnId = srcConn && ['mssql', 'postgres'].includes(srcConn.db_type) ? srcConn.id : tgtConn.id;
      const cloudConnId = srcConn && ['mongodb', 'firestore', 'firebase_rtdb'].includes(srcConn.db_type) ? srcConn.id : tgtConn.id;

      const localCols = await window.electronAPI.inspectSchema(localConnId, pipelineForm.local_entity);
      const cloudFields = await window.electronAPI.inspectSchema(cloudConnId, pipelineForm.cloud_entity);

      setSourceSchema(localCols.map(c => c.column));
      setTargetSchema(cloudFields.map(f => f.column));
    } catch (err) {
      alert('Failed to introspect schemas: ' + err.message);
    } finally {
      setSchemaLoading(false);
    }
  };

  const handleAutoMatch = async () => {
    const mappedLocalFields = pipelineForm.mapping_rules.map(r => r.localField);
    const mappedCloudFields = pipelineForm.mapping_rules.map(r => r.cloudField);

    const unmappedSource = sourceSchema.filter(col => !mappedLocalFields.includes(col));
    const unmappedTarget = targetSchema.filter(field => !mappedCloudFields.includes(field));

    if (unmappedSource.length === 0 || unmappedTarget.length === 0) {
      alert('No unmapped fields available to match.');
      return;
    }
    try {
      const suggestions = await window.electronAPI.autoMatch(unmappedSource, unmappedTarget);
      setPipelineForm(prev => ({
        ...prev,
        mapping_rules: [...prev.mapping_rules, ...suggestions]
      }));
    } catch (err) {
      alert(err.message);
    }
  };

  const handleSelectRelationalColumn = (col) => {
    if (mappingInput.localField === col) {
      setMappingInput(prev => ({ ...prev, localField: '' }));
    } else {
      if (mappingInput.cloudField) {
        setPipelineForm(prev => ({
          ...prev,
          mapping_rules: [
            ...prev.mapping_rules.filter(r => r.localField !== col && r.cloudField !== mappingInput.cloudField),
            { localField: col, cloudField: mappingInput.cloudField }
          ]
        }));
        setMappingInput({ localField: '', cloudField: '' });
      } else {
        setMappingInput(prev => ({ ...prev, localField: col }));
      }
    }
  };

  const handleSelectDocumentPath = (field) => {
    if (mappingInput.cloudField === field) {
      setMappingInput(prev => ({ ...prev, cloudField: '' }));
    } else {
      if (mappingInput.localField) {
        setPipelineForm(prev => ({
          ...prev,
          mapping_rules: [
            ...prev.mapping_rules.filter(r => r.localField !== mappingInput.localField && r.cloudField !== field),
            { localField: mappingInput.localField, cloudField: field }
          ]
        }));
        setMappingInput({ localField: '', cloudField: '' });
      } else {
        setMappingInput(prev => ({ ...prev, cloudField: field }));
      }
    }
  };

  const handleSavePipeline = async (e) => {
    e.preventDefault();
    const { name, source_connector_id, target_connector_id, local_entity, cloud_entity, mapping_rules } = pipelineForm;
    if (!name || !source_connector_id || !target_connector_id || !local_entity || !cloud_entity) {
      alert('Please fill out all required pipeline parameters.');
      return;
    }
    if (mapping_rules.length === 0) {
      alert('Please define at least one schema attribute mapping rule.');
      return;
    }

    const pid = pipelineForm.pipeline_id || 'pipe_' + Math.random().toString(36).substring(2, 9);
    try {
      await window.electronAPI.savePipeline({
        ...pipelineForm,
        pipeline_id: pid,
        mapping_rules_json: JSON.stringify(mapping_rules)
      });
      loadPipelines();
      setPipelineForm({
        pipeline_id: '',
        name: '',
        sync_direction: 'local-to-cloud',
        source_connector_id: '',
        target_connector_id: '',
        local_entity: '',
        cloud_entity: '',
        conflict_policy: 'last-write-wins',
        sync_interval_ms: 10000,
        mapping_rules: [],
        is_active: 1
      });
      setSourceSchema([]);
      setTargetSchema([]);
    } catch (err) {
      alert('Error saving pipeline: ' + err.message);
    }
  };

  // Math/Metrics helpers (Aggregated to focus on data within the day)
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

  // Header status indicator
  let headerDotColor = 'bg-zinc-400';
  let headerText = 'No Connectors';
  let isHeaderPing = false;

  if (!systemActive) {
    headerDotColor = 'bg-orange-400';
    headerText = 'Engine Offline';
    isHeaderPing = false;
  } else if (connectors.length === 0) {
    headerDotColor = 'bg-zinc-400';
    headerText = 'No Connectors';
    isHeaderPing = false;
  } else if (activePipelinesCount === 0) {
    headerDotColor = 'bg-blue-400';
    headerText = 'Standby Nodes';
    isHeaderPing = true;
  } else if (haltedCount > 0) {
    headerDotColor = 'bg-red-500';
    headerText = `${haltedCount} Faulted Link(s)`;
    isHeaderPing = true;
  } else {
    headerDotColor = 'bg-green-500';
    headerText = `${activePipelinesCount} Nodes Active`;
    isHeaderPing = true;
  }

  const localEntitiesList = connectorEntities[pipelineForm.source_connector_id] || [];
  const cloudEntitiesList = connectorEntities[pipelineForm.target_connector_id] || [];
  const localLoading = entitiesLoading[pipelineForm.source_connector_id] || false;
  const cloudLoading = entitiesLoading[pipelineForm.target_connector_id] || false;

  const mappedLocalFields = pipelineForm.mapping_rules.map(r => r.localField);
  const mappedCloudFields = pipelineForm.mapping_rules.map(r => r.cloudField);

  const unmappedSource = sourceSchema.filter(col => !mappedLocalFields.includes(col));
  const unmappedTarget = targetSchema.filter(field => !mappedCloudFields.includes(field));

  return (
    <div className="flex flex-col h-screen w-screen bg-zinc-950 text-zinc-50 overflow-hidden">
      {/* Horizontal Header / Navigation Bar */}
      <header className="h-12 border-b border-zinc-800 bg-zinc-900/40 flex items-center justify-between px-4 select-none shrink-0">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <Shuffle className="w-4 h-4 text-blue-500 animate-pulse" />
            <span className="font-bold tracking-tight text-xs text-zinc-200">DATA BRIDGE V2</span>
          </div>

          <nav className="flex items-center gap-1">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                activeTab === 'dashboard'
                  ? 'bg-zinc-850 text-zinc-50 font-bold'
                  : 'text-zinc-500 hover:bg-zinc-850/50 hover:text-zinc-100'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              Dashboard
            </button>
            <button
              onClick={() => setActiveTab('connectors')}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                activeTab === 'connectors'
                  ? 'bg-zinc-850 text-zinc-50 font-bold'
                  : 'text-zinc-500 hover:bg-zinc-850/50 hover:text-zinc-100'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Connectors
            </button>
            <button
              onClick={() => setActiveTab('pipelines')}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                activeTab === 'pipelines'
                  ? 'bg-zinc-850 text-zinc-50 font-bold'
                  : 'text-zinc-500 hover:bg-zinc-850/50 hover:text-zinc-100'
              }`}
            >
              <Shuffle className="w-3.5 h-3.5" />
              Pipelines
            </button>
            <button
              onClick={() => setActiveTab('logs')}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                activeTab === 'logs'
                  ? 'bg-zinc-850 text-zinc-50 font-bold'
                  : 'text-zinc-500 hover:bg-zinc-850/50 hover:text-zinc-100'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              Live Logs
            </button>
          </nav>
        </div>

        {/* Right Action Switchboard */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 border-r border-zinc-800 pr-4 select-none">
            <span className="relative flex h-1.5 w-1.5">
              {isHeaderPing && (
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${headerDotColor} opacity-75`}></span>
              )}
              <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${headerDotColor}`}></span>
            </span>
            <span className="text-[10px] text-zinc-400 font-semibold tracking-tight">{headerText}</span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
              systemActive ? 'bg-green-950 text-green-400 border border-green-900/30' : 'bg-zinc-800 text-zinc-400 border border-zinc-700/30'
            }`}>
              {systemActive ? 'ACTIVE' : 'HALTED'}
            </span>
            <button
              onClick={async () => {
                const nextActive = !systemActive;
                setSystemActive(nextActive);
                try {
                  await window.electronAPI.toggleEngine(nextActive);
                  loadPipelines();
                } catch (err) {
                  console.error('Failed to toggle engine:', err);
                }
              }}
              className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded text-xs font-bold transition-all border ${
                systemActive
                  ? 'bg-red-950/20 text-red-500 hover:bg-red-950/40 border-red-900/50'
                  : 'bg-green-950/20 text-green-500 hover:bg-green-950/40 border-green-900/50'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {systemActive ? 'Halt Engine' : 'Resume Engine'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Panel Viewport */}
      <main className="flex-1 flex flex-col bg-zinc-950 overflow-hidden">
        {/* Dynamic Canvas Container */}
        <div className="flex-1 overflow-y-auto p-4">
          {/* TAB 1: DASHBOARD */}
          {activeTab === 'dashboard' && (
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
                        onClick={() => setTimeframe(opt.value)}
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
                                setSelectedPipelineLogFilter(p.pipeline_id);
                                setActiveTab('logs');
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
          )}

          {/* TAB 2: CONNECTORS */}
          {activeTab === 'connectors' && (
            <div className="grid grid-cols-3 gap-3 items-stretch h-[calc(100vh-7.5rem)]">
              {/* Connector Config Form */}
              <form onSubmit={handleSaveConnector} className="bg-zinc-900/40 border border-zinc-800 rounded-lg p-4 col-span-1 flex flex-col gap-3 h-full">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center">
                    {isEditingConnector ? 'Edit Connector' : 'Register Connector Pool'}
                    <InfoTooltip text="Configure database connection credentials and pool parameters to use as sources or targets." />
                  </h3>
                  {isEditingConnector && (
                    <button
                      type="button"
                      onClick={() => {
                        setConnectorForm({ id: '', name: '', db_type: 'postgres', config: {} });
                        setIsEditingConnector(false);
                        setTestResult(null);
                      }}
                      className="text-[10px] font-semibold text-zinc-400 hover:text-zinc-200 border border-zinc-800 px-2 py-1 rounded transition-colors cursor-pointer bg-zinc-950 flex items-center gap-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Back
                    </button>
                  )}
                </div>
                
                <div className="flex flex-col gap-1.5">
                  <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Node Pool Name</label>
                  <input
                    type="text"
                    required
                    disabled={testLoading}
                    placeholder="e.g. Production_Postgres_Store"
                    value={connectorForm.name}
                    onChange={(e) => setConnectorForm(prev => ({ ...prev, name: e.target.value }))}
                    className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500 disabled:opacity-50"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Database Type Driver</label>
                  <select
                    value={connectorForm.db_type}
                    disabled={testLoading || isEditingConnector}
                    onChange={(e) => {
                      const val = e.target.value;
                      setConnectorForm(prev => ({ ...prev, db_type: val, config: {} }));
                      setTestResult(null);
                    }}
                    className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500 disabled:opacity-50"
                  >
                    <option value="postgres">PostgreSQL</option>
                    <option value="mssql">SQL Server</option>
                    <option value="mongodb">MongoDB Atlas/Cluster</option>
                    <option value="firestore">Firebase Firestore</option>
                    <option value="firebase_rtdb">Firebase Real-time DB</option>
                  </select>
                </div>

                {/* DB specific configs */}
                {['postgres', 'mssql'].includes(connectorForm.db_type) && (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2 flex flex-col gap-1">
                        <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Host Server</label>
                        <input
                          type="text"
                          disabled={testLoading}
                          placeholder="localhost"
                          value={connectorForm.config.host || ''}
                          onChange={(e) => setConnectorForm(prev => ({ ...prev, config: { ...prev.config, host: e.target.value } }))}
                          className="bg-zinc-950 border border-zinc-800 rounded px-3 py-1.5 text-xs text-zinc-200 outline-none disabled:opacity-50"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Port</label>
                        <input
                          type="number"
                          disabled={testLoading}
                          placeholder={connectorForm.db_type === 'postgres' ? '5432' : '1433'}
                          value={connectorForm.config.port || ''}
                          onChange={(e) => setConnectorForm(prev => ({ ...prev, config: { ...prev.config, port: e.target.value } }))}
                          className="bg-zinc-950 border border-zinc-800 rounded px-3 py-1.5 text-xs text-zinc-200 outline-none disabled:opacity-50"
                        />
                      </div>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Target Database</label>
                      <input
                        type="text"
                        disabled={testLoading}
                        placeholder="db_name"
                        value={connectorForm.config.database || ''}
                        onChange={(e) => setConnectorForm(prev => ({ ...prev, config: { ...prev.config, database: e.target.value } }))}
                        className="bg-zinc-950 border border-zinc-800 rounded px-3 py-1.5 text-xs text-zinc-200 outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Username</label>
                        <input
                          type="text"
                          disabled={testLoading}
                          placeholder="admin"
                          value={connectorForm.config.username || ''}
                          onChange={(e) => setConnectorForm(prev => ({ ...prev, config: { ...prev.config, username: e.target.value } }))}
                          className="bg-zinc-950 border border-zinc-800 rounded px-3 py-1.5 text-xs text-zinc-200 outline-none disabled:opacity-50"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Password</label>
                        <input
                          type="password"
                          disabled={testLoading}
                          placeholder="password"
                          value={connectorForm.config.password || ''}
                          onChange={(e) => setConnectorForm(prev => ({ ...prev, config: { ...prev.config, password: e.target.value } }))}
                          className="bg-zinc-950 border border-zinc-800 rounded px-3 py-1.5 text-xs text-zinc-200 outline-none disabled:opacity-50"
                        />
                      </div>
                    </div>

                    {connectorForm.db_type === 'mssql' && (
                      <div className="flex flex-col gap-2 mt-2 border-t border-zinc-800 pt-2.5">
                        <label className="flex items-center gap-2 text-[10px] font-bold text-zinc-500 uppercase tracking-wider select-none cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={testLoading}
                            checked={connectorForm.config.encrypt !== false}
                            onChange={(e) => setConnectorForm(prev => ({
                              ...prev,
                              config: { ...prev.config, encrypt: e.target.checked }
                            }))}
                            className="w-3.5 h-3.5 rounded border border-zinc-800 text-blue-500 bg-zinc-950 focus:ring-0 cursor-pointer disabled:opacity-50"
                          />
                          <span>Encrypt Connection</span>
                        </label>
                        <label className="flex items-center gap-2 text-[10px] font-bold text-zinc-500 uppercase tracking-wider select-none cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={testLoading}
                            checked={connectorForm.config.trustServerCertificate === true}
                            onChange={(e) => setConnectorForm(prev => ({
                              ...prev,
                              config: { ...prev.config, trustServerCertificate: e.target.checked }
                            }))}
                            className="w-3.5 h-3.5 rounded border border-zinc-800 text-blue-500 bg-zinc-950 focus:ring-0 cursor-pointer disabled:opacity-50"
                          />
                          <span>Trust Server Certificate</span>
                        </label>
                      </div>
                    )}

                    {connectorForm.db_type === 'postgres' && (
                      <div className="flex flex-col gap-2 mt-2 border-t border-zinc-800 pt-2.5">
                        <label className="flex items-center gap-2 text-[10px] font-bold text-zinc-500 uppercase tracking-wider select-none cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={testLoading}
                            checked={connectorForm.config.ssl === true}
                            onChange={(e) => setConnectorForm(prev => ({
                              ...prev,
                              config: { ...prev.config, ssl: e.target.checked }
                            }))}
                            className="w-3.5 h-3.5 rounded border border-zinc-800 text-blue-500 bg-zinc-950 focus:ring-0 cursor-pointer disabled:opacity-50"
                          />
                          <span>Enable SSL (rejectUnauthorized)</span>
                        </label>
                      </div>
                    )}
                  </>
                )}

                {connectorForm.db_type === 'mongodb' && (
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Connection URI</label>
                    <input
                      type="text"
                      disabled={testLoading}
                      placeholder="mongodb+srv://admin:pwd@cluster.mongodb.net"
                      value={connectorForm.config.uri || ''}
                      onChange={(e) => setConnectorForm(prev => ({ ...prev, config: { ...prev.config, uri: e.target.value } }))}
                      className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none disabled:opacity-50"
                    />
                    <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mt-2">Database Name</label>
                    <input
                      type="text"
                      disabled={testLoading}
                      placeholder="production"
                      value={connectorForm.config.database || ''}
                      onChange={(e) => setConnectorForm(prev => ({ ...prev, config: { ...prev.config, database: e.target.value } }))}
                      className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none disabled:opacity-50"
                    />
                  </div>
                )}

                {['firestore', 'firebase_rtdb'].includes(connectorForm.db_type) && (
                  <>
                    <div className="flex flex-col gap-1.5">
                      <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Project ID</label>
                      <input
                        type="text"
                        disabled={testLoading}
                        placeholder="my-firebase-project"
                        value={connectorForm.config.projectId || ''}
                        onChange={(e) => setConnectorForm(prev => ({ ...prev, config: { ...prev.config, projectId: e.target.value } }))}
                        className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Client Email</label>
                      <input
                        type="text"
                        disabled={testLoading}
                        placeholder="firebase-adminsdk@..."
                        value={connectorForm.config.clientEmail || ''}
                        onChange={(e) => setConnectorForm(prev => ({ ...prev, config: { ...prev.config, clientEmail: e.target.value } }))}
                        className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Private Key</label>
                      <textarea
                        rows={3}
                        disabled={testLoading}
                        placeholder="-----BEGIN PRIVATE KEY-----\n..."
                        value={connectorForm.config.privateKey || ''}
                        onChange={(e) => setConnectorForm(prev => ({ ...prev, config: { ...prev.config, privateKey: e.target.value } }))}
                        className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-[10px] font-mono text-zinc-200 outline-none resize-none disabled:opacity-50"
                      />
                    </div>
                    {connectorForm.db_type === 'firebase_rtdb' && (
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Database URL</label>
                        <input
                          type="text"
                          disabled={testLoading}
                          placeholder="https://databaseName.firebaseio.com"
                          value={connectorForm.config.databaseURL || ''}
                          onChange={(e) => setConnectorForm(prev => ({ ...prev, config: { ...prev.config, databaseURL: e.target.value } }))}
                          className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none disabled:opacity-50"
                        />
                      </div>
                    )}
                  </>
                )}

                {/* Tester output */}
                {testResult !== null && (
                  <div className={`p-2.5 rounded text-xs flex items-start gap-2 ${
                    testResult.success
                      ? 'border-2 border-emerald-600 text-emerald-700'
                      : 'bg-red-950/20 border border-red-900 text-red-400'
                  }`}>
                    {testResult.success ? <Check className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />}
                    <div>
                      <div className="font-bold">{testResult.success ? 'Success' : 'Connection Failed'}</div>
                      <div className="text-[10px] leading-normal mt-0.5">{testResult.success ? 'Database connection pool established successfully.' : testResult.error}</div>
                    </div>
                  </div>
                )}

                {/* Controls */}
                <div className="grid grid-cols-2 gap-2 mt-auto pt-4 border-t border-zinc-800">
                  <button
                    type="button"
                    onClick={handleTestConnector}
                    disabled={testLoading || isConnectorInvalid}
                    className="py-2 rounded text-xs font-semibold bg-zinc-950 hover:bg-zinc-850 border border-zinc-800 text-zinc-50 disabled:opacity-30 transition-opacity cursor-pointer"
                  >
                    {testLoading ? 'Testing...' : 'Test Pool'}
                  </button>
                  <button
                    type="submit"
                    disabled={testLoading || isConnectorInvalid}
                    className="py-2 rounded text-xs font-semibold bg-zinc-900 border border-blue-500 hover:bg-zinc-850 text-zinc-50 disabled:opacity-30 transition-opacity cursor-pointer"
                  >
                    {isEditingConnector ? 'Save Changes' : 'Register Pool'}
                  </button>
                </div>
              </form>

              {/* Connector List */}
              <div className="col-span-2 bg-zinc-900/40 border border-zinc-800 rounded-lg p-4 flex flex-col gap-3 h-full overflow-hidden">
                <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center">
                  Registered Connector Pools ({connectors.length})
                  <InfoTooltip text="Active data source and target connectors currently registered with the engine." />
                </h3>
                <div className="flex-1 overflow-y-auto pr-1 flex flex-col gap-2">
                  {connectors.length === 0 ? (
                    <div className="bg-zinc-900/10 border border-zinc-800 border-dashed rounded-lg p-8 text-center select-none flex flex-col items-center justify-center gap-2 h-full">
                      <Database className="w-6 h-6 text-zinc-500 mb-1" />
                      <span className="text-xs font-bold text-zinc-200 uppercase tracking-wide">No Connector Pools</span>
                      <span className="text-[10px] text-zinc-500 max-w-xs leading-normal">Configure database pools on the left to catalog schemas and register targets.</span>
                    </div>
                  ) : (
                    connectors.map(c => {
                      const isEditingThis = isEditingConnector && connectorForm.id === c.id;
                      return (
                        <div 
                          key={c.id} 
                          className={`rounded-lg p-3 flex items-center justify-between transition-all ${
                            isEditingThis 
                              ? 'bg-zinc-850 border-2 border-blue-500 shadow-sm' 
                              : 'bg-zinc-900/30 border border-zinc-800'
                          }`}
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <Database className="w-4 h-4 text-blue-500" />
                              <span className="text-xs font-bold text-zinc-200">{c.name}</span>
                              <span className="text-[9px] font-bold bg-zinc-800 text-zinc-400 px-1.5 py-0.5 rounded uppercase">{c.db_type}</span>
                            </div>
                            <div className="text-[10px] text-zinc-500 mt-1.5 font-mono">
                              {c.config.host || c.config.uri || c.config.projectId || 'Firebase Service File'}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              disabled={testLoading}
                              onClick={() => {
                                setConnectorForm(c);
                                setIsEditingConnector(true);
                              }}
                              className="p-1.5 rounded hover:bg-zinc-850 text-zinc-500 hover:text-zinc-50 disabled:opacity-35 cursor-pointer"
                            >
                              <Settings className="w-4 h-4" />
                            </button>
                            <button
                              disabled={testLoading}
                              onClick={() => handleDeleteConnector(c.id)}
                              className="p-1.5 rounded hover:bg-red-50 text-zinc-500 hover:text-red-700 disabled:opacity-35 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: PIPELINES */}
          {activeTab === 'pipelines' && (
            <div className="grid grid-cols-3 gap-3 items-stretch h-[calc(100vh-7.5rem)]">
              {/* Pipeline creator form */}
              <form onSubmit={handleSavePipeline} className="bg-zinc-900/40 border border-zinc-800 rounded-lg p-4 col-span-1 flex flex-col gap-2.5 h-full overflow-y-auto">
                <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center">
                  Create Pipeline Link
                  <InfoTooltip text="Establish a new synchronization mapping between a relational table and a document collection." />
                </h3>
                
                <div className="flex flex-col gap-1.5">
                  <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Pipeline Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. residents_sync_production"
                    value={pipelineForm.name}
                    onChange={(e) => setPipelineForm(prev => ({ ...prev, name: e.target.value }))}
                    className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Relational Database</label>
                  <select
                    value={pipelineForm.source_connector_id}
                    onChange={(e) => handleSelectLocalConnector(e.target.value)}
                    className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500"
                  >
                    <option value="">-- Choose Relational Database --</option>
                    {connectors.filter(c => ['postgres', 'mssql'].includes(c.db_type)).map(c => (
                      <option key={c.id} value={c.id}>{c.name} ({c.db_type})</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Document Database</label>
                  <select
                    value={pipelineForm.target_connector_id}
                    onChange={(e) => handleSelectCloudConnector(e.target.value)}
                    className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500"
                  >
                    <option value="">-- Choose Document Database --</option>
                    {connectors.filter(c => ['mongodb', 'firestore', 'firebase_rtdb'].includes(c.db_type)).map(c => (
                      <option key={c.id} value={c.id}>{c.name} ({c.db_type})</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
                      Relational Table {localLoading && <span className="text-[9px] text-zinc-400 lowercase italic animate-pulse">(loading...)</span>}
                    </label>
                    <select
                      value={pipelineForm.local_entity}
                      onChange={(e) => setPipelineForm(prev => ({ ...prev, local_entity: e.target.value }))}
                      className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500"
                    >
                      <option value="">-- Choose Table --</option>
                      {localEntitiesList.map(table => (
                        <option key={table} value={table}>{table}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
                      Document Collection {cloudLoading && <span className="text-[9px] text-zinc-400 lowercase italic animate-pulse">(loading...)</span>}
                    </label>
                    <select
                      value={pipelineForm.cloud_entity}
                      onChange={(e) => setPipelineForm(prev => ({ ...prev, cloud_entity: e.target.value }))}
                      className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500"
                    >
                      <option value="">-- Choose Collection --</option>
                      {cloudEntitiesList.map(col => (
                        <option key={col} value={col}>{col}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={handleLoadSchemas}
                    disabled={schemaLoading || isIntrospectionInvalid}
                    className="py-1.5 rounded text-xs font-semibold bg-zinc-900 border border-zinc-800 hover:bg-zinc-850 text-zinc-50 disabled:opacity-30 transition-opacity cursor-pointer"
                  >
                    {schemaLoading ? 'Inspecting...' : 'Load & Introspect Schemas'}
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Direction Matrix</label>
                  <select
                    value={pipelineForm.sync_direction}
                    onChange={(e) => setPipelineForm(prev => ({ ...prev, sync_direction: e.target.value }))}
                    className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500"
                  >
                    <option value="local-to-cloud">Relational DB → Document DB</option>
                    <option value="cloud-to-local">Document DB → Relational DB</option>
                    <option value="two-way">Two-Way Synchronous Link</option>
                  </select>
                </div>

                {pipelineForm.sync_direction === 'two-way' && (
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Collision Policy</label>
                    <select
                      value={pipelineForm.conflict_policy}
                      onChange={(e) => setPipelineForm(prev => ({ ...prev, conflict_policy: e.target.value }))}
                      className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500"
                    >
                      <option value="last-write-wins">Last-Write-Wins (Timestamp)</option>
                      <option value="source-authoritative">Relational DB Authoritative</option>
                      <option value="cloud-authoritative">Document DB Authoritative</option>
                    </select>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Sync Interval (ms)</label>
                  <input
                    type="number"
                    value={pipelineForm.sync_interval_ms}
                    onChange={(e) => setPipelineForm(prev => ({ ...prev, sync_interval_ms: Number(e.target.value) }))}
                    className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isPipelineInvalid}
                  className="py-2.5 rounded text-xs font-bold bg-zinc-900 border border-blue-500 hover:bg-zinc-850 text-zinc-50 disabled:opacity-30 transition-opacity mt-auto cursor-pointer"
                >
                  Create Pipeline Thread
                </button>
              </form>

              {/* Mapping Canvas Grid */}
              <div className="col-span-2 flex flex-col gap-3 h-full overflow-y-auto pr-1">
                {/* Visual Schemas Loader & Auto Matcher */}
                <div className="bg-zinc-900/30 border border-zinc-800 rounded-lg p-4">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center">
                      Schema Introspection Sandbox
                      <InfoTooltip text="Visualize and map table columns to collection attributes using interactive click-to-link mapping." />
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAutoMatch}
                        disabled={unmappedSource.length === 0 || unmappedTarget.length === 0}
                        className="flex items-center gap-1 px-3 py-1 rounded bg-blue-50 hover:bg-blue-100 border border-blue-200 text-zinc-50 text-[10px] font-bold disabled:opacity-30 transition-opacity"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Phonetic Auto-Match
                      </button>
                      <InfoTooltip text="Automatically match relational columns to document attributes using a phonetically-based text similarity heuristic." align="right" />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {/* Source schema catalog */}
                    <div className="border border-zinc-800 bg-zinc-950/40 rounded p-3 h-48 flex flex-col">
                      <div className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-2 shrink-0">Discovered Relational Columns</div>
                      <div className="flex-1 overflow-y-auto pr-1">
                        {unmappedSource.length === 0 ? (
                          <div className="text-xs text-zinc-500 italic py-6 text-center">No columns loaded yet. Click Inspect above.</div>
                        ) : (
                          unmappedSource.map(col => {
                            const isSelected = mappingInput.localField === col;
                            const isDimmed = mappingInput.localField !== '' && !isSelected;
                            return (
                              <div
                                key={col}
                                onClick={() => handleSelectRelationalColumn(col)}
                                className={`text-[11px] p-1.5 mb-1 rounded border cursor-pointer flex justify-between items-center transition-all ${
                                  isSelected
                                    ? 'bg-blue-950/45 border-blue-500/80 text-blue-200'
                                    : isDimmed
                                      ? 'bg-zinc-900/20 border-zinc-900/50 text-zinc-500 opacity-40 hover:opacity-60'
                                      : 'bg-zinc-900/50 hover:bg-zinc-800/50 border-zinc-800 text-zinc-300'
                                }`}
                              >
                                <span className="font-mono">{col}</span>
                                <ChevronRight className={`w-3 h-3 ${isSelected ? 'text-blue-400' : 'text-zinc-650'}`} />
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Target schema catalog */}
                    <div className="border border-zinc-800 bg-zinc-950/40 rounded p-3 h-48 flex flex-col">
                      <div className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-2 shrink-0">Discovered Document Paths</div>
                      <div className="flex-1 overflow-y-auto pr-1">
                        {unmappedTarget.length === 0 ? (
                          <div className="text-xs text-zinc-500 italic py-6 text-center">No fields loaded yet. Click Inspect above.</div>
                        ) : (
                          unmappedTarget.map(field => {
                            const isSelected = mappingInput.cloudField === field;
                            const isDimmed = mappingInput.cloudField !== '' && !isSelected;
                            return (
                              <div
                                key={field}
                                onClick={() => handleSelectDocumentPath(field)}
                                className={`text-[11px] p-1.5 mb-1 rounded border cursor-pointer flex justify-between items-center transition-all ${
                                  isSelected
                                    ? 'bg-blue-950/45 border-blue-500/80 text-blue-200'
                                    : isDimmed
                                      ? 'bg-zinc-900/20 border-zinc-900/50 text-zinc-500 opacity-40 hover:opacity-60'
                                      : 'bg-zinc-900/50 hover:bg-zinc-800/50 border-zinc-800 text-zinc-300'
                                }`}
                              >
                                <span className="font-mono">{field}</span>
                                <ChevronRight className={`w-3 h-3 ${isSelected ? 'text-blue-400' : 'text-zinc-650'}`} />
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Mapped Rules Display Grid */}
                <div className="bg-zinc-900/30 border border-zinc-800 rounded-lg p-4">
                  <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-3 flex items-center">
                    Active Attribute Mappings
                    <InfoTooltip text="The set of fields that will be synchronized between the relational database and the document database." position="top" />
                  </h3>
                  <div className="border border-zinc-800 rounded overflow-hidden h-[162px] overflow-y-auto pr-0.5">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="bg-zinc-950 border-b border-zinc-800 text-[9px] font-bold text-zinc-500 uppercase tracking-wider">
                          <th className="p-2 border-r border-zinc-800">Relational Column</th>
                          <th className="p-2 border-r border-zinc-800">Document Path</th>
                          <th className="p-2 w-10 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pipelineForm.mapping_rules.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="p-4 text-center text-xs text-zinc-500 italic">No mapped rules defined. Use Auto-Match or manually map links.</td>
                          </tr>
                        ) : (
                          pipelineForm.mapping_rules.map((rule, idx) => (
                            <tr key={idx} className="border-b border-zinc-800/50 bg-zinc-900/20 hover:bg-zinc-900/40 text-xs">
                              <td className="p-2 border-r border-zinc-800 font-mono text-zinc-300">{rule.localField}</td>
                              <td className="p-2 border-r border-zinc-800 font-mono text-zinc-300">{rule.cloudField}</td>
                              <td className="p-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => setPipelineForm(prev => ({
                                    ...prev,
                                    mapping_rules: prev.mapping_rules.filter(r => r.localField !== rule.localField)
                                  }))}
                                  className="text-zinc-500 hover:text-red-500 p-0.5 rounded"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Active running pipelines view */}
                <div className="bg-zinc-900/30 border border-zinc-800 rounded-lg p-4">
                  <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-3 flex items-center">
                    Saved Pipeline Links
                    <InfoTooltip text="Configured database-to-database pipelines that can be run or disabled." position="top" />
                  </h3>
                  <div className="flex flex-col gap-2 h-48 overflow-y-auto pr-1">
                    {pipelines.length === 0 ? (
                      <div className="bg-zinc-900/10 border border-zinc-800 rounded-lg p-6 text-center select-none flex flex-col items-center justify-center gap-1.5 h-full">
                        <Shuffle className="w-5 h-5 text-zinc-500" />
                        <span className="text-xs font-bold text-zinc-200 uppercase tracking-wide">No Active Pipelines</span>
                        <span className="text-[10px] text-zinc-500 max-w-xs leading-normal">Formulate field mappings on the left to activate synchronization threads.</span>
                      </div>
                    ) : (
                      pipelines.map(p => (
                        <div key={p.pipeline_id} className="flex items-center justify-between p-3 bg-zinc-900/50 border border-zinc-800 rounded-md shrink-0">
                          <div>
                            <div className="text-xs font-bold text-zinc-200">{p.name}</div>
                            <div className="text-[10px] text-zinc-500 mt-1 font-mono">
                              {p.local_entity} → {p.cloud_entity} ({p.sync_direction})
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            {(() => {
                              const pipeLastLog = telemetryLogs.find(l => l.pipeline_id === p.pipeline_id || l.pipelineId === p.pipeline_id);
                              const isFaulted = p.is_active === 1 && pipeLastLog?.status === 'ERROR';
                              const statusLabel = p.is_active !== 1 ? 'Disabled' : !systemActive ? 'Halted' : isFaulted ? 'Faulted' : 'Active';
                              const statusStyle = p.is_active !== 1
                                ? 'bg-zinc-850 text-zinc-500 border-zinc-800'
                                : !systemActive
                                  ? 'bg-orange-950/20 text-orange-500 border-orange-900/30'
                                  : isFaulted
                                    ? 'bg-red-950/20 text-red-500 border-red-900/30'
                                    : 'bg-green-950 text-green-400 border-green-900/30';
                              return (
                                <div className="flex items-center gap-1.5">
                                  <span
                                    onClick={() => {
                                      setSelectedPipelineLogFilter(p.pipeline_id);
                                      setActiveTab('logs');
                                    }}
                                    title="Click to view logs for this pipeline"
                                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase border cursor-pointer transition-all hover:scale-105 ${statusStyle}`}
                                  >
                                    {statusLabel}
                                  </span>
                                  {isFaulted && (
                                    <InfoTooltip text={pipeLastLog.error_message || pipeLastLog.errorMessage || 'Connection or synchronization fault detected.'} position="top" />
                                  )}
                                </div>
                              );
                            })()}
                            <button
                              type="button"
                              onClick={() => handleTogglePipeline(p.pipeline_id)}
                              className={`px-3 py-1 rounded text-[10px] font-bold uppercase transition-colors ${
                                p.is_active === 1
                                  ? 'bg-green-50 text-green-800 border border-green-200 hover:bg-green-100'
                                  : 'bg-zinc-950 text-zinc-50 border border-zinc-800 hover:bg-zinc-850'
                              }`}
                            >
                              {p.is_active === 1 ? 'Enabled' : 'Disabled'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePipeline(p.pipeline_id)}
                              className="p-1.5 rounded hover:bg-red-50 text-zinc-500 hover:text-red-700"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: LIVE LOGS */}
          {activeTab === 'logs' && (
            <div className="flex flex-col h-[calc(100vh-6.5rem)] bg-zinc-950 border border-zinc-800 rounded-lg overflow-hidden">
              {/* Toolbar */}
              <div className="h-12 border-b border-zinc-800 px-4 flex items-center justify-between bg-zinc-900/30 select-none">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mr-2 flex items-center select-none">
                    Level Filter
                    <InfoTooltip text="Real-time engine telemetry and sync activity log stream filtered by category." />
                  </span>
                  <button
                    onClick={() => setLogFilter('ALL')}
                    className={`px-2.5 py-1 rounded text-[10px] font-bold ${
                      logFilter === 'ALL' ? 'bg-zinc-850 text-zinc-100 border border-zinc-700' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    All Output
                  </button>
                  <button
                    onClick={() => setLogFilter('ERROR')}
                    className={`px-2.5 py-1 rounded text-[10px] font-bold ${
                      logFilter === 'ERROR' ? 'bg-red-50 text-red-800 border border-red-200' : 'text-zinc-500 hover:text-zinc-100'
                    }`}
                  >
                    Errors Only
                  </button>
                  <button
                    onClick={() => setLogFilter('SUCCESS')}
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
                    onChange={e => setSelectedPipelineLogFilter(e.target.value)}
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
                    onClick={handleClearLogs}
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
                              Pipeline <span className="font-bold text-stone-100 underline cursor-pointer" onClick={() => setActiveTab('pipelines')}>{l.pipelineId}</span> encountered a connection/synchronization fault: <span className="italic">{l.errorMessage || l.error_message}</span>
                            </span>
                          ) : (
                            <span className="text-stone-300">
                              Pipeline <span className="font-bold text-stone-100 underline cursor-pointer" onClick={() => setActiveTab('pipelines')}>{l.pipelineId}</span> synced successfully. Direction: <span className="text-blue-400 uppercase font-semibold">{l.direction}</span>. Processed <span className="text-stone-100 font-bold">{l.recordsProcessed || l.records_processed}</span> records in <span className="text-stone-400 font-semibold">{l.durationMs || l.execution_duration_ms}ms</span>.
                            </span>
                          )}
                        </div>
                      </div>
                    ))
                })()}
                <div ref={terminalEndRef} />
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
