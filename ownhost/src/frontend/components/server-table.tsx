import { Link } from "react-router-dom";
import type { ServerDetails, ServerAddress, ServerStatus } from "../lib/mock-api";

interface StatusBadgeProps {
  status: ServerStatus;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const badgeClass = {
    started: "badge-success",
    stopped: "badge-error",
    pending: "badge-warning",
  }[status];

  return <span className={`badge ${badgeClass}`}>{status}</span>;
}

interface AddressDisplayProps {
  addresses: ServerAddress[];
}

export function AddressDisplay({ addresses }: AddressDisplayProps) {
  if (addresses.length === 0) return <span>N/A</span>;

  const first = addresses[0];
  let display = first.remoteAddress
    ? `${first.localPort} -> ${first.remoteAddress}:${first.remotePort}`
    : `localhost:${first.localPort}`;

  if (addresses.length > 1) {
    display += ` +${addresses.length - 1}`;
  }

  return <span>{display}</span>;
}

interface ServerRowProps {
  server: ServerDetails;
}

export function ServerRow({ server }: ServerRowProps) {
  return (
    <tr className="hover">
      <td>
        <Link to={`/servers/${server.name}`} className="link link-hover">
          {server.name}
        </Link>
      </td>
      <td>
        <AddressDisplay addresses={server.addresses} />
      </td>
      <td>
        <StatusBadge status={server.status} />
      </td>
      <td>
        {server.players.current} / {server.players.max}
      </td>
      <td>{server.version}</td>
      <td>
        {server.ram.used} / {server.ram.allocated}
      </td>
      <td>{server.disk.used}</td>
      <td>{server.cpu.percent}%</td>
    </tr>
  );
}

interface ServerTableProps {
  servers: ServerDetails[];
}

export function ServerTable({ servers }: ServerTableProps) {
  if (servers.length === 0) {
    return (
      <div className="text-center p-8 text-base-content/60">
        No servers found. Create one to get started!
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="table table-zebra">
        <thead>
          <tr>
            <th>Name</th>
            <th>Address</th>
            <th>Status</th>
            <th>Players</th>
            <th>Version</th>
            <th>RAM</th>
            <th>Disk</th>
            <th>CPU</th>
          </tr>
        </thead>
        <tbody>
          {servers.map((server) => (
            <ServerRow key={server.name} server={server} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
