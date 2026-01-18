import { useParams } from "react-router-dom";

export function ServerNetworking() {
  const { serverName } = useParams<{ serverName: string }>();

  return (
    <div>
      <p>Networking page for {serverName}</p>
    </div>
  )
}
