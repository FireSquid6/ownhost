import { Outlet } from "react-router-dom";


export function ServerLayout() {
  return (
    <div>
      <p>The server layout was rendered</p>
      <Outlet />
    </div>
  )

}
