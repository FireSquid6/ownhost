import { NavLink } from "react-router-dom";

interface TabButtonProps {
  to: string;
  children: React.ReactNode;
}

export function TabButton({ to, children }: TabButtonProps) {
  return (
    <NavLink
      to={to}
      end
      className={({ isActive }) => `tab ${isActive ? "tab-active" : ""}`}
    >
      {children}
    </NavLink>
  );
}

interface TabNavProps {
  serverName: string;
}

export function TabNav({ serverName }: TabNavProps) {
  return (
    <div className="overflow-x-auto">
      <div className="tabs tabs-boxed bg-base-200 inline-flex">
        <TabButton to={`/servers/${serverName}`}>Console</TabButton>
        <TabButton to={`/servers/${serverName}/worlds`}>Worlds</TabButton>
        <TabButton to={`/servers/${serverName}/files`}>Files</TabButton>
        <TabButton to={`/servers/${serverName}/config`}>Config</TabButton>
        <TabButton to={`/servers/${serverName}/networking`}>Networking</TabButton>
      </div>
    </div>
  );
}
