import { useParams } from "react-router-dom";

export function ServerWorlds() {
  const { serverName } = useParams<{ serverName: string }>();

  return (
    <div className="p-4">
      Server worlds for {serverName}
    </div>
  );
}
