import React from 'react';
import {
  Shuffle,
  Sparkles,
  ChevronRight,
  Trash2
} from 'lucide-react';
import InfoTooltip from './InfoTooltip';

export default function PipelinesTab({
  pipelines,
  pipelineForm,
  connectors,
  telemetryLogs,
  systemActive,
  connectorEntities,
  entitiesLoading,
  mappingInput,
  sourceSchema,
  targetSchema,
  schemaLoading,
  isIntrospectionInvalid,
  isPipelineInvalid,
  onSave,
  onLoadSchemas,
  onAutoMatch,
  onSelectLocalConnector,
  onSelectCloudConnector,
  onTogglePipeline,
  onDeletePipeline,
  onChangeForm,
  onChangeMappingInput,
  onSelectRelationalColumn,
  onSelectDocumentPath,
  onSetActiveTab,
  onSetSelectedPipelineLogFilter
}) {
  const localEntitiesList = connectorEntities[pipelineForm.source_connector_id] || [];
  const cloudEntitiesList = connectorEntities[pipelineForm.target_connector_id] || [];
  const localLoading = entitiesLoading[pipelineForm.source_connector_id] || false;
  const cloudLoading = entitiesLoading[pipelineForm.target_connector_id] || false;

  const mappedLocalFields = pipelineForm.mapping_rules.map(r => r.localField);
  const mappedCloudFields = pipelineForm.mapping_rules.map(r => r.cloudField);

  const unmappedSource = sourceSchema.filter(col => !mappedLocalFields.includes(col));
  const unmappedTarget = targetSchema.filter(field => !mappedCloudFields.includes(field));

  return (
    <div className="grid grid-cols-3 gap-3 items-stretch h-[calc(100vh-7.5rem)]">
      {/* Pipeline creator form */}
      <form onSubmit={onSave} className="bg-zinc-900/40 border border-zinc-800 rounded-lg p-4 col-span-1 flex flex-col gap-2.5 h-full overflow-y-auto">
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
            onChange={(e) => onChangeForm(prev => ({ ...prev, name: e.target.value }))}
            className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Relational Database</label>
          <select
            value={pipelineForm.source_connector_id}
            onChange={(e) => onSelectLocalConnector(e.target.value)}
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
            onChange={(e) => onSelectCloudConnector(e.target.value)}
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
              onChange={(e) => onChangeForm(prev => ({ ...prev, local_entity: e.target.value }))}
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
              onChange={(e) => onChangeForm(prev => ({ ...prev, cloud_entity: e.target.value }))}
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
            onClick={onLoadSchemas}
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
            onChange={(e) => onChangeForm(prev => ({ ...prev, sync_direction: e.target.value }))}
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
              onChange={(e) => onChangeForm(prev => ({ ...prev, conflict_policy: e.target.value }))}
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
            onChange={(e) => onChangeForm(prev => ({ ...prev, sync_interval_ms: Number(e.target.value) }))}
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
                onClick={onAutoMatch}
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
                        onClick={() => onSelectRelationalColumn(col)}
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
                        onClick={() => onSelectDocumentPath(field)}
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
                          onClick={() => onChangeForm(prev => ({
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
                              onSetSelectedPipelineLogFilter(p.pipeline_id);
                              onSetActiveTab('logs');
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
                      onClick={() => onTogglePipeline(p.pipeline_id)}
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
                      onClick={() => onDeletePipeline(p.pipeline_id)}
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
  );
}
