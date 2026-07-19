import React from 'react';
import {
  Database,
  Settings,
  Trash2,
  Check,
  AlertCircle,
  ArrowLeft
} from 'lucide-react';
import InfoTooltip from './InfoTooltip';

export default function ConnectorsTab({
  connectors,
  connectorForm,
  isEditingConnector,
  testResult,
  testLoading,
  isConnectorInvalid,
  onSave,
  onTest,
  onDelete,
  onChangeForm,
  onChangeEditing,
  onChangeTestResult
}) {
  return (
    <div className="grid grid-cols-3 gap-3 items-stretch h-[calc(100vh-7.5rem)]">
      {/* Connector Config Form */}
      <form onSubmit={onSave} className="bg-zinc-900/40 border border-zinc-800 rounded-lg p-4 col-span-1 flex flex-col gap-3 h-full">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center">
            {isEditingConnector ? 'Edit Connector' : 'Register Connector Pool'}
            <InfoTooltip text="Configure database connection credentials and pool parameters to use as sources or targets." />
          </h3>
          {isEditingConnector && (
            <button
              type="button"
              onClick={() => {
                onChangeForm({ id: '', name: '', db_type: 'postgres', config: {} });
                onChangeEditing(false);
                onChangeTestResult(null);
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
            onChange={(e) => onChangeForm(prev => ({ ...prev, name: e.target.value }))}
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
              onChangeForm(prev => ({ ...prev, db_type: val, config: {} }));
              onChangeTestResult(null);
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
            {/* PostgreSQL mode toggle */}
            {connectorForm.db_type === 'postgres' && (
              <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 p-0.5 rounded w-fit">
                <button
                  type="button"
                  disabled={testLoading}
                  onClick={() => {
                    if (connectorForm.config?.connectionString !== undefined) {
                      onChangeForm(prev => {
                        const { connectionString, ...restConfig } = prev.config;
                        return {
                          ...prev,
                          config: {
                            ...restConfig,
                            host: '',
                            port: '',
                            database: '',
                            username: '',
                            password: ''
                          }
                        };
                      });
                      onChangeTestResult(null);
                    }
                  }}
                  className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                    connectorForm.config?.connectionString === undefined
                      ? 'bg-zinc-850 text-zinc-100 border border-zinc-700'
                      : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
                  }`}
                >
                  Connection Parameters
                </button>
                <button
                  type="button"
                  disabled={testLoading}
                  onClick={() => {
                    if (connectorForm.config?.connectionString === undefined) {
                      onChangeForm(prev => {
                        const { host, port, database, username, password, ...restConfig } = prev.config;
                        return {
                          ...prev,
                          config: {
                            ...restConfig,
                            connectionString: ''
                          }
                        };
                      });
                      onChangeTestResult(null);
                    }
                  }}
                  className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                    connectorForm.config?.connectionString !== undefined
                      ? 'bg-zinc-850 text-zinc-100 border border-zinc-700'
                      : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
                  }`}
                >
                  Connection URI
                </button>
              </div>
            )}

            {/* URI mode — PostgreSQL only */}
            {connectorForm.db_type === 'postgres' && connectorForm.config?.connectionString !== undefined && (
              <>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Connection URI</label>
                  <input
                    type="text"
                    required
                    disabled={testLoading}
                    placeholder="postgresql://postgres:password@db.xxxxx.supabase.co:6543/postgres"
                    value={connectorForm.config.connectionString || ''}
                    onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, connectionString: e.target.value } }))}
                    className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500 disabled:opacity-50 font-mono"
                  />
                </div>
                <label className="flex items-center gap-2 text-[10px] font-bold text-zinc-500 uppercase tracking-wider select-none cursor-pointer mt-1">
                  <input
                    type="checkbox"
                    disabled={testLoading}
                    checked={connectorForm.config.ssl === true}
                    onChange={(e) => onChangeForm(prev => ({
                      ...prev,
                      config: { ...prev.config, ssl: e.target.checked }
                    }))}
                    className="w-3.5 h-3.5 rounded border border-zinc-800 text-blue-500 bg-zinc-950 focus:ring-0 cursor-pointer disabled:opacity-50"
                  />
                  <span>Enable SSL</span>
                </label>
              </>
            )}

            {/* Fields mode — PostgreSQL (non-URI) or MSSQL */}
            {(connectorForm.db_type === 'mssql' || (connectorForm.db_type === 'postgres' && connectorForm.config?.connectionString === undefined)) && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2 flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Host Server</label>
                    <input
                      type="text"
                      disabled={testLoading}
                      placeholder="localhost"
                      value={connectorForm.config.host || ''}
                      onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, host: e.target.value } }))}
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
                      onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, port: e.target.value } }))}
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
                    onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, database: e.target.value } }))}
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
                      onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, username: e.target.value } }))}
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
                      onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, password: e.target.value } }))}
                      className="bg-zinc-950 border border-zinc-800 rounded px-3 py-1.5 text-xs text-zinc-200 outline-none disabled:opacity-50"
                    />
                  </div>
                </div>

                {connectorForm.db_type === 'postgres' && (
                  <label className="flex items-center gap-2 text-[10px] font-bold text-zinc-500 uppercase tracking-wider select-none cursor-pointer mt-1">
                    <input
                      type="checkbox"
                      disabled={testLoading}
                      checked={connectorForm.config.ssl === true}
                      onChange={(e) => onChangeForm(prev => ({
                        ...prev,
                        config: { ...prev.config, ssl: e.target.checked }
                      }))}
                      className="w-3.5 h-3.5 rounded border border-zinc-800 text-blue-500 bg-zinc-950 focus:ring-0 cursor-pointer disabled:opacity-50"
                    />
                    <span>Enable SSL</span>
                  </label>
                )}
              </>
            )}

            {connectorForm.db_type === 'mssql' && (
              <div className="flex flex-col gap-2 mt-2 border-t border-zinc-800 pt-2.5">
                <label className="flex items-center gap-2 text-[10px] font-bold text-zinc-500 uppercase tracking-wider select-none cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={testLoading}
                    checked={connectorForm.config.encrypt !== false}
                    onChange={(e) => onChangeForm(prev => ({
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
                    onChange={(e) => onChangeForm(prev => ({
                      ...prev,
                      config: { ...prev.config, trustServerCertificate: e.target.checked }
                    }))}
                    className="w-3.5 h-3.5 rounded border border-zinc-800 text-blue-500 bg-zinc-950 focus:ring-0 cursor-pointer disabled:opacity-50"
                  />
                  <span>Trust Server Certificate</span>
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
              onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, uri: e.target.value } }))}
              className="bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-xs text-zinc-200 outline-none disabled:opacity-50"
            />
            <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mt-2">Database Name</label>
            <input
              type="text"
              disabled={testLoading}
              placeholder="production"
              value={connectorForm.config.database || ''}
              onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, database: e.target.value } }))}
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
                onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, projectId: e.target.value } }))}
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
                onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, clientEmail: e.target.value } }))}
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
                onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, privateKey: e.target.value } }))}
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
                  onChange={(e) => onChangeForm(prev => ({ ...prev, config: { ...prev.config, databaseURL: e.target.value } }))}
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
            onClick={onTest}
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
                        onChangeForm(c);
                        onChangeEditing(true);
                      }}
                      className="p-1.5 rounded hover:bg-zinc-850 text-zinc-500 hover:text-zinc-50 disabled:opacity-35 cursor-pointer"
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                    <button
                      disabled={testLoading}
                      onClick={() => onDelete(c.id)}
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
  );
}
