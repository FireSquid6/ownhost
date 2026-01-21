import { useParams } from "react-router-dom";

export function ServerConfig() {
  const { serverName } = useParams<{ serverName: string }>();

  return (
    <div className="p-4">
      Server config for {serverName}
    </div>
  );
}
