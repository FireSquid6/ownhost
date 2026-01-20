import { Outlet, useParams } from "react-router-dom";
import { ServerSidebar } from "../components/server-sidebar";
import { TabNav } from "../components/tabs";
import { RamWidget, PlayerCountWidget, DiskWidget, CpuWidget } from "../components/stat-widgets";
import { ServerControlButton } from "../components/console";
import { useServerDetails } from "../lib/queries";

export function ServerLayout() {
  const { serverName } = useParams<{ serverName: string }>();
  const { data: server, isLoading } = useServerDetails(serverName || "");

  if (!serverName) {
    return <div className="p-4">No server selected</div>;
  }

  return (
    <div className="flex h-[calc(100vh-64px)]">
      <ServerSidebar />
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="bg-base-200 p-4 border-b border-base-300">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h1 className="text-2xl font-bold">
                {serverName}
                {server && <span className="text-base-content/60 ml-2">- {server.version}</span>}
              </h1>
            </div>
            {server && <ServerControlButton serverName={serverName} status={server.status} />}
          </div>
          <TabNav serverName={serverName} />
        </div>

        {server && (
          <div className="stats stats-horizontal shadow bg-base-100 border-b border-base-300">
            <RamWidget
              used={server.ram.used}
              allocated={server.ram.allocated}
              usedBytes={server.ram.usedBytes}
              allocatedBytes={server.ram.allocatedBytes}
            />
            <PlayerCountWidget current={server.players.current} max={server.players.max} />
            <DiskWidget used={server.disk.used} />
            <CpuWidget percent={server.cpu.percent} />
          </div>
        )}

        <div className="flex-1 overflow-hidden">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
