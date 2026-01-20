import { useParams } from "react-router-dom";

export function ServerFiles() {
  const { serverName } = useParams<{ serverName: string }>();

  return (
    <div className="p-4">
      Server files for {serverName}
    </div>
  );
}
