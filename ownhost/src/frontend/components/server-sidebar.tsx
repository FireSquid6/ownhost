import { NavLink } from "react-router-dom";
import { Server } from "lucide-react";
import { useServers, useAllServerDetails } from "../lib/queries";
import { StatusBadge } from "./server-table";

interface ServerSidebarItemProps {
  name: string;
  status?: "started" | "stopped" | "pending";
}

export function ServerSidebarItem({ name, status }: ServerSidebarItemProps) {
  return (
    <li>
      <NavLink
        to={`/servers/${name}`}
        className={({ isActive }) =>
          `flex items-center gap-2 ${isActive ? "active" : ""}`
        }
      >
        <Server size={16} />
        <span className="flex-1">{name}</span>
        {status && <StatusBadge status={status} />}
      </NavLink>
    </li>
  );
}

export function ServerSidebar() {
  const { data: serverNames, isLoading } = useServers();
  const { data: serverDetails } = useAllServerDetails();

  if (isLoading) {
    return (
      <div className="w-60 bg-base-200 p-4 h-full flex-shrink-0">
        <h2 className="font-bold text-lg mb-4">Servers</h2>
        <div className="text-base-content/60">Loading...</div>
      </div>
    );
  }

  const serverMap = new Map(serverDetails?.map((s) => [s.name, s]) || []);

  return (
    <div className="w-60 bg-base-200 p-4 overflow-y-auto h-full flex-shrink-0">
      <h2 className="font-bold text-lg mb-4">Servers</h2>
      {!serverNames || serverNames.length === 0 ? (
        <div className="text-base-content/60">No servers</div>
      ) : (
        <ul className="menu gap-1">
          {serverNames.map((name) => (
            <ServerSidebarItem
              key={name}
              name={name}
              status={serverMap.get(name)?.status}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
