import { Elysia } from "elysia";


export const authPlugin = new Elysia({ name: "auth" })
  .derive({ as: "global"}, ({ headers }) => {
    return {
      forceAuthenticated: () => {
        
      }
      authenticateToken: (token: string) => {

      }
    }
  })
