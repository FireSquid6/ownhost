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

  const first = addresses[0]!;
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
      <td className="whitespace-nowrap">
        <Link to={`/servers/${server.name}`} className="link link-primary font-semibold">
          {server.name}
        </Link>
      </td>
      <td className="whitespace-nowrap">
        <AddressDisplay addresses={server.addresses} />
      </td>
      <td>
        <StatusBadge status={server.status} />
      </td>
      <td className="whitespace-nowrap">
        {server.players.current} / {server.players.max}
      </td>
      <td className="whitespace-nowrap hidden md:table-cell">{server.version}</td>
      <td className="whitespace-nowrap hidden lg:table-cell">
        {server.ram.used} / {server.ram.allocated}
      </td>
      <td className="whitespace-nowrap hidden lg:table-cell">{server.disk.used}</td>
      <td className="whitespace-nowrap hidden lg:table-cell">{server.cpu.percent}%</td>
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
      <table className="table table-zebra w-full">
        <thead>
          <tr>
            <th className="whitespace-nowrap">Name</th>
            <th className="whitespace-nowrap">Address</th>
            <th className="whitespace-nowrap">Status</th>
            <th className="whitespace-nowrap">Players</th>
            <th className="whitespace-nowrap hidden md:table-cell">Version</th>
            <th className="whitespace-nowrap hidden lg:table-cell">RAM</th>
            <th className="whitespace-nowrap hidden lg:table-cell">Disk</th>
            <th className="whitespace-nowrap hidden lg:table-cell">CPU</th>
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
