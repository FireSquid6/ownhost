import { Elysia } from "elysia";
import { cookiePlugin } from "./cookie";
import { getSessionWithToken } from "@/db/auth";


export const authPlugin = new Elysia({ name: "auth" })
  .use(cookiePlugin)
  .derive({ as: "global"}, ({ getSessionToken, set }) => {
    return {
      forceAuthenticated: async () => {
        const token = getSessionToken();

        if (!token) {
          set.status = 401;
          throw new Error("Not signed in. No token (provide in either header or cookie)");
        }

        const session = await getSessionWithToken(token);

        if (!session) {
          set.status = 401;
          throw new Error("Not signed in.");
        }

        if (session.session.expiresAt <= new Date()) {
          set.status = 401;
          throw new Error("Not signed in. Session expired");
        }

        return session;
      },
      getAuthStatus: async () => {
        const token = getSessionToken();

        if (!token) {
          return null;
        }

        return await getSessionWithToken(token);
      },
    }
  });
