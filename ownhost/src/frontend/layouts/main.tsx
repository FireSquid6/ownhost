import { NavLink, Outlet } from "react-router-dom"


// this is the main layout of which everyting else is an outlet of
export function MainLayout() {
  return (
    <>
      <div className="p-2 flex gap-2">
        <NavLink to="/" className={({ isActive }) => isActive ? "font-bold" : ""}>
          Home
        </NavLink>{" "}
        <NavLink to="/servers/" className={({ isActive }) => isActive ? "font-bold" : ""}>
          About
        </NavLink>
      </div>
      <hr />
      <Outlet />
    </>
  )
}
