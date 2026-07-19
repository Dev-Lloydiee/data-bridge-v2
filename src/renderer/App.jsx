import React, { useState, useEffect, useRef } from 'react';
import {
  Activity,
  Database,
  Shuffle,
  Terminal,
  Power
} from 'lucide-react';
import DashboardTab from './components/DashboardTab';
import ConnectorsTab from './components/ConnectorsTab';
import PipelinesTab from './components/PipelinesTab';
import LogsTab from './components/LogsTab';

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
      (connectorForm.config.connectionString
        ? !connectorForm.config.connectionString.trim()
        : (!connectorForm.config.host || !connectorForm.config.database || (!connectorForm.config.user && !connectorForm.config.username))));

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

  const haltedCount = pipelines.filter(p => p.is_active === 1 && telemetryLogs.find(l => l.pipeline_id === p.pipeline_id || l.pipelineId === p.pipeline_id)?.status === 'ERROR').length;
  const activePipelinesCount = pipelines.filter(p => p.is_active === 1).length;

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
          {activeTab === 'dashboard' && (
            <DashboardTab
              systemTime={systemTime}
              todayStats={todayStats}
              systemActive={systemActive}
              connectors={connectors}
              pipelines={pipelines}
              telemetryLogs={telemetryLogs}
              throughputData={throughputData}
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
              onSetActiveTab={setActiveTab}
              onSetSelectedPipelineLogFilter={setSelectedPipelineLogFilter}
            />
          )}

          {activeTab === 'connectors' && (
            <ConnectorsTab
              connectors={connectors}
              connectorForm={connectorForm}
              isEditingConnector={isEditingConnector}
              testResult={testResult}
              testLoading={testLoading}
              isConnectorInvalid={isConnectorInvalid}
              onSave={handleSaveConnector}
              onTest={handleTestConnector}
              onDelete={handleDeleteConnector}
              onChangeForm={setConnectorForm}
              onChangeEditing={setIsEditingConnector}
              onChangeTestResult={setTestResult}
            />
          )}

          {activeTab === 'pipelines' && (
            <PipelinesTab
              pipelines={pipelines}
              pipelineForm={pipelineForm}
              connectors={connectors}
              telemetryLogs={telemetryLogs}
              systemActive={systemActive}
              connectorEntities={connectorEntities}
              entitiesLoading={entitiesLoading}
              mappingInput={mappingInput}
              sourceSchema={sourceSchema}
              targetSchema={targetSchema}
              schemaLoading={schemaLoading}
              isIntrospectionInvalid={isIntrospectionInvalid}
              isPipelineInvalid={isPipelineInvalid}
              onSave={handleSavePipeline}
              onLoadSchemas={handleLoadSchemas}
              onAutoMatch={handleAutoMatch}
              onSelectLocalConnector={handleSelectLocalConnector}
              onSelectCloudConnector={handleSelectCloudConnector}
              onTogglePipeline={handleTogglePipeline}
              onDeletePipeline={handleDeletePipeline}
              onChangeForm={setPipelineForm}
              onChangeMappingInput={setMappingInput}
              onSelectRelationalColumn={handleSelectRelationalColumn}
              onSelectDocumentPath={handleSelectDocumentPath}
              onSetActiveTab={setActiveTab}
              onSetSelectedPipelineLogFilter={setSelectedPipelineLogFilter}
            />
          )}

          {activeTab === 'logs' && (
            <LogsTab
              telemetryLogs={telemetryLogs}
              pipelines={pipelines}
              logFilter={logFilter}
              selectedPipelineLogFilter={selectedPipelineLogFilter}
              logsClearedTimestamp={logsClearedTimestamp}
              terminalEndRef={terminalEndRef}
              onLogFilterChange={setLogFilter}
              onSelectedPipelineLogFilterChange={setSelectedPipelineLogFilter}
              onClearLogs={handleClearLogs}
              onSetActiveTab={setActiveTab}
            />
          )}
        </div>
      </main>
    </div>
  );
}
