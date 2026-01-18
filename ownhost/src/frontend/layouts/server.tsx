import { Outlet } from "@tanstack/react-router";


export function ServerLayout() {
  return (
    <div>
      <p>The server layout was rendered</p>
      <Outlet />
    </div>
  )

}
